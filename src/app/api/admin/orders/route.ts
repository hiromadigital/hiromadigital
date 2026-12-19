import {stockOwner} from '@/app/lib/headquarters'
import {hqOrder} from '@/app/lib/headquarters'
import { withAdminActivity } from '@/app/lib/adminActivity'
import { NextRequest, NextResponse } from 'next/server'
import { getCurrentUser } from '@/app/lib/auth'
import { buildOrderCancellationEvidence } from '@/app/lib/orderCancellation'
import prisma from '@/app/lib/prisma'
import {
  processDeliveredProductBinaryOrder,
  reportPendingProductBinarySettlement,
  PRODUCT_BINARY_WAITING_PAYMENT_WARNING,
} from '@/app/lib/productBinary'
import { finalizeReservedStock, releaseOrderStock } from '@/app/lib/inventoryReservation'
import { boundedPage, boundedPageSize } from '@/app/lib/pagination'

// ── GET all distributor orders with filter, search & pagination ──
export async function GET(req: NextRequest) {
  try {
    const user = await getCurrentUser()
    if (!user || user.role !== 'admin') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const { searchParams } = req.nextUrl
    const status   = searchParams.get('status')   || 'all'
    const type     = searchParams.get('type')     || 'all'
    const level    = searchParams.get('level')    || 'all'
    const search   = searchParams.get('search')   || ''
    const page     = boundedPage(searchParams.get('page'))
    const pageSize = boundedPageSize(searchParams.get('pageSize'))

    const distRoles = level === 'all'
      ? ['regional', 'provincial', 'city', 'reseller']
      : [level]

    const where: Record<string, unknown> = {
      buyer: { role: { in: distRoles } },
      ...(status !== 'all' && { status }),
      ...(type   !== 'all' && { order_type: type }),
      ...(search && {
        OR: [
          { order_number: { contains: search, mode: 'insensitive' } },
          { buyer:  { full_name: { contains: search, mode: 'insensitive' } } },
          { buyer:  { username:  { contains: search, mode: 'insensitive' } } },
          { seller: { full_name: { contains: search, mode: 'insensitive' } } },
        ],
      }),
    }

    const [total, orders, summaryRaw] = await Promise.all([
      prisma.order.count({ where }),

      prisma.order.findMany({
        where,
        orderBy: { created_at: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: {
          id:                true,
          order_number:      true,
          order_type:        true,
          status:            true,
          total_amount:      true,
          created_at:        true,
          notes:             true,
          payment_method:    true,
          payment_reference: true,
          payment_status:    true,
          cancelled_at: true,
          cancelled_by_actor_id: true,
          cancelled_by_name: true,
          cancelled_by_role: true,
          cancellation_reason: true,
          buyer:  { select: { full_name: true, username: true, role: true } },
          seller: { select: { full_name: true, username: true, role: true } },
          items: {
            select: {
              quantity:  true,
              unit_price: true,
              subtotal:  true,
              product:   { select: { name: true, type: true } },
            },
          },
        },
      }),

      prisma.order.groupBy({
        by: ['status'],
        where: { buyer: { role: { in: ['regional', 'provincial', 'city', 'reseller'] } } },
        _count: { status: true },
      }),
    ])

    const summary = { total: 0, pending: 0, processing: 0, delivered: 0, cancelled: 0 }
    for (const row of summaryRaw) {
      const count = row._count.status
      summary.total += count
      if (row.status === 'pending')    summary.pending    = count
      if (row.status === 'processing') summary.processing = count
      if (row.status === 'delivered')  summary.delivered  = count
      if (row.status === 'cancelled')  summary.cancelled  = count
    }

    const tags=orders.length?await prisma.$queryRaw<{order_id:string}[]>`SELECT order_id FROM hq_dispatch WHERE order_id=ANY(${orders.map(o=>o.id)}::text[])`:[]
    const hqIds=new Set(tags.map(t=>t.order_id))
    return NextResponse.json({
      orders:orders.map(o=>({...o,hq:hqIds.has(o.id)})), summary,
      meta: { total, page, pageSize, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
    })
  } catch (error) {
    console.error('[ADMIN ORDERS GET ERROR]', error)
    return NextResponse.json({ error: 'Something went wrong.' }, { status: 500 })
  }
}

// ── PATCH update order status + payment_status + credit buyer + deduct admin inventory ──
export async function PATCH(req: NextRequest) {
  return withAdminActivity(req, async () => {
  try {
    const user = await getCurrentUser()
    if (!user || user.role !== 'admin') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const { order_id, status, payment_status, cancellation_reason } = await req.json()
    if(typeof order_id==='string'&&await hqOrder(prisma,order_id))return NextResponse.json({error:'Sogod HQ processes this order. Open Headquarters to monitor it.'},{status:409})
    const allowed = ['pending', 'processing', 'delivered', 'cancelled']

    if (!order_id || (!status && !payment_status)) {
      return NextResponse.json({ error: 'Invalid request.' }, { status: 400 })
    }

    if (status && !allowed.includes(status)) {
      return NextResponse.json({ error: 'Invalid status.' }, { status: 400 })
    }

    const order = await prisma.order.findFirst({
      where:   { id: order_id, buyer: { role: { in: ['regional', 'provincial', 'city', 'reseller'] } } },
      include: { items: true },
    })
    if (!order) {
      return NextResponse.json({ error: 'Order not found.' }, { status: 404 })
    }

    if (!status && payment_status === 'paid') {
      if (order.status === 'cancelled') {
        return NextResponse.json({ error: 'A cancelled order cannot be marked paid.' }, { status: 409 })
      }
      if (order.payment_status === 'paid') {
        return NextResponse.json({ success: true, order })
      }
    }

    // Allow payment_status updates on finalized orders
    if ((order.status === 'delivered' || order.status === 'cancelled') && status) {
      return NextResponse.json({ error: 'Order is already finalized.' }, { status: 400 })
    }

    // ── Validate admin stock before delivering ──
    if (status === 'delivered') {
      const productIds = order.items.map((i) => i.product_id)

      const [adminInventory, products] = await Promise.all([
        prisma.inventory.findMany({
          where:  { owner_id: await stockOwner(prisma,order.seller_id), product_id: { in: productIds } },
          select: { product_id: true, quantity: true },
        }),
        prisma.product.findMany({
          where:  { id: { in: productIds } },
          select: { id: true, name: true },
        }),
      ])

      const adminInvMap    = new Map(adminInventory.map((i) => [i.product_id, i.quantity]))
      const productNameMap = new Map(products.map((p) => [p.id, p.name]))

      const stockErrors = order.items
        .filter((item) => (adminInvMap.get(item.product_id) ?? 0) < item.quantity)
        .map((item) =>
          `"${productNameMap.get(item.product_id) || item.product_id}": need ${item.quantity}, have ${adminInvMap.get(item.product_id) ?? 0}`
        )

      if (stockErrors.length > 0) {
        return NextResponse.json({
          error: `Insufficient admin stock:\n${stockErrors.join('\n')}`,
        }, { status: 400 })
      }
    }

    // ── Transaction: update status + payment_status + credit buyer + deduct admin ──
    const updated = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('hiroma.order_actor', ${user.actor_id || user.id}, true)`
      const paymentUpdate = payment_status === 'paid' && order.payment_status !== 'paid'
        ? { payment_status, payment_verified_by_actor_id: user.actor_id || user.id }
        : payment_status ? { payment_status } : {}
      if (status) {
        const claimed = await tx.order.updateMany({
          where: { id: order_id, status: order.status },
          data: { status, ...paymentUpdate, ...(status === 'cancelled' && buildOrderCancellationEvidence(user, cancellation_reason, 'admin')) },
        })
        if (claimed.count !== 1) throw new Error('ORDER_ALREADY_TRANSITIONED')
      } else {
        const claimed = await tx.order.updateMany({
          where: { id: order_id, status: order.status, payment_status: order.payment_status },
          data: paymentUpdate,
        })
        if (claimed.count !== 1) throw new Error('ORDER_ALREADY_TRANSITIONED')
      }

      if (status === 'delivered') {
        await finalizeReservedStock(tx, await stockOwner(tx,order.seller_id), order.items)
        for (const item of order.items) {
          // 1. Credit buyer inventory
          await tx.inventory.upsert({
            where: {
              owner_id_product_id: {
                owner_id:   order.buyer_id,
                product_id: item.product_id,
              },
            },
            update: { quantity: { increment: item.quantity } },
            create: {
              owner_id:            order.buyer_id,
              product_id:          item.product_id,
              quantity:            item.quantity,
              low_stock_threshold: 10,
            },
          })

        }
      } else if (status === 'cancelled') {
        await releaseOrderStock(tx, await stockOwner(tx,order.seller_id), order.items)
      }

      return tx.order.findUniqueOrThrow({ where: { id: order_id } })
    })

    let rewardsPending = false
    let rewardsWarning: string | undefined
    const buyerRole = (await prisma.user.findUnique({
      where: { id: order.buyer_id },
      select: { role: true },
    }))?.role

    // The database qualifies Product Binary only after both facts are true.
    // This also settles an order that was delivered first and paid later.
    if (updated.status === 'delivered' && buyerRole === 'reseller' && updated.payment_status !== 'paid') {
      rewardsPending = true
      rewardsWarning = PRODUCT_BINARY_WAITING_PAYMENT_WARNING
    } else if (updated.status === 'delivered' && updated.payment_status === 'paid') {
      try {
        if (buyerRole === 'reseller') {
          await processDeliveredProductBinaryOrder(order.id)
        }
      } catch (e) {
        rewardsPending = true
        rewardsWarning = reportPendingProductBinarySettlement(order.id, e, {
          id: user.id,
          name: user.full_name,
          role: user.role,
        }).rewards_warning
        console.error('[ADMIN ORDERS] Product binary pairing error:', e)
      }
    }

    return NextResponse.json({
      success: true,
      order: updated,
      rewards_pending: rewardsPending,
      ...(rewardsWarning ? { rewards_warning: rewardsWarning } : {}),
    })
  } catch (error) {
    if (error instanceof Error && error.message === 'ORDER_ALREADY_TRANSITIONED') {
      return NextResponse.json({ error: 'The order changed. Refresh before trying again.' }, { status: 409 })
    }
    console.error('[ADMIN ORDERS PATCH ERROR]', error)
    return NextResponse.json({ error: 'Something went wrong.' }, { status: 500 })
  }

  })
}
