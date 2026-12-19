import {stockOwner} from '@/app/lib/headquarters'
import { createRequestIdentity, readRequestReceipt, lockRequestReceipt, saveRequestReceipt, RequestReceiptError } from '@/app/lib/requestReceipt'
import { parseOrderReplacements, reserveOrderReplacements, orderReplacementError } from '@/app/lib/orderReplacements'
import { NextRequest, NextResponse } from 'next/server'
import { getCurrentUser } from '@/app/lib/auth'
import { buildOrderCancellationEvidence } from '@/app/lib/orderCancellation'
import prisma from '@/app/lib/prisma'
import { resolveOrderingSupplier, assertOrderingSupplier, OrderingSupplierChangedError } from '@/app/lib/orderingSupplier'
import { finalizeReservedStock, InsufficientStockError, releaseOrderStock, reserveOrderStock, validateStockItems } from '@/app/lib/inventoryReservation'
import { canUpdateOrderPaymentStatus, isAllowedOrderPaymentStatus } from '@/app/lib/orderPaymentAuthorization'
import { boundedPage, boundedPageSize } from '@/app/lib/pagination'
// ── Resolve provincial's supplier ──

export async function GET(req: NextRequest) {
  try {
    const user = await getCurrentUser()
    if (!user || user.role !== 'provincial') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const { searchParams } = req.nextUrl
    const tab      = searchParams.get('tab')      || 'my_orders'
    const status   = searchParams.get('status')   || 'all'
    const type     = searchParams.get('type')     || 'all'
    const search   = searchParams.get('search')   || ''
    const page     = boundedPage(searchParams.get('page'))
    const pageSize = boundedPageSize(searchParams.get('pageSize'))

    const isBuyer       = tab === 'my_orders'
    const isCityOrders  = tab === 'city_orders'

    // Get city distributors under this provincial for city_dist_orders tab
    let cityDistIds: string[] = []
    if (isCityOrders) {
      const profile = await prisma.distributorProfile.findUnique({
        where:  { user_id: user.id },
        select: { province_code: true },
      })
      const cityDists = await prisma.distributorProfile.findMany({
        where:  { dist_level: 'city', province_code: profile?.province_code || 'NONE' },
        select: { user_id: true },
      })
      cityDistIds = cityDists.map((c) => c.user_id)
    }

    const where: Record<string, unknown> = {
      ...(isCityOrders
        ? { buyer_id: { in: cityDistIds } }
        : isBuyer
        ? { buyer_id: user.id }
        : { seller_id: user.id, buyer: { role: 'city' } }
      ),
      ...(status !== 'all' && { status }),
      ...(type   !== 'all' && { order_type: type }),
      ...(search && {
        [isBuyer ? 'seller' : 'buyer']: {
          OR: [
            { full_name: { contains: search, mode: 'insensitive' } },
            { username:  { contains: search, mode: 'insensitive' } },
          ],
        },
      }),
    }

    const [total, orders, summaryRaw, supplier] = await Promise.all([
      prisma.order.count({ where }),
      prisma.order.findMany({
        where,
        orderBy: { created_at: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: {
          id: true, order_type: true, status: true, total_amount: true,
          created_at: true, notes: true,
          payment_method:      true,
          payment_reference:   true,
          payment_status:      true,
          buyer:  { select: { full_name: true, username: true, role: true } },
          seller: { select: { full_name: true, username: true, role: true } },
          items: {
            select: {
              quantity: true, unit_price: true, subtotal: true,
              product: { select: { name: true, type: true } },
            },
          },
        },
      }),
      prisma.order.groupBy({
        by: ['status'],
        where: isCityOrders
          ? { buyer_id: { in: cityDistIds } }
          : isBuyer
          ? { buyer_id: user.id }
          : { seller_id: user.id, buyer: { role: 'city' } },
        _count: { status: true },
      }),
      isBuyer ? resolveOrderingSupplier(prisma, user.id, 'provincial') : Promise.resolve(null),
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

    return NextResponse.json({
      orders, summary, supplier,
      meta: { total, page, pageSize, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
    })
  } catch (error) {
    const replacementError = orderReplacementError(error)
    if (replacementError) return NextResponse.json({ error: replacementError }, { status: 409 })
    console.error('[PROVINCIAL ORDERS GET ERROR]', error)
    return NextResponse.json({ error: 'Something went wrong.' }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser()
    if (!user || user.role !== 'provincial') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const body = await req.json()
    const request = createRequestIdentity(req, 'provincial', user.id, user.actor_id || user.id, body)
    const replay = await readRequestReceipt(prisma, request)
    if (replay) return NextResponse.json({ success: true, order: replay })

    const {
      order_type, notes, items,
      payment_method, payment_reference, supplier_id, replacements,
    } = body

    if (!items || !Array.isArray(items) || items.length === 0)
      return NextResponse.json({ error: 'Order must have at least one item.' }, { status: 400 })
    if (!validateStockItems(items))
      return NextResponse.json({ error: 'Each item must have a valid product and positive whole-number quantity.' }, { status: 400 })

    if (!['online', 'offline'].includes(order_type))
      return NextResponse.json({ error: 'Invalid order type.' }, { status: 400 })

    const supplier = await resolveOrderingSupplier(prisma, user.id, 'provincial')
    if (!supplier)
      return NextResponse.json({ error: 'No supplier found. Contact admin.' }, { status: 400 })

    assertOrderingSupplier(supplier_id, supplier)
    const replacementSelection = parseOrderReplacements(replacements)

    const productIds = items.map((i: { product_id: string }) => i.product_id)
    const products   = await prisma.product.findMany({
      where: { id: { in: productIds }, is_active: true, area_visibility: { none: { distributor: { user_id: user.id }, is_visible: false } } },
      select: { id: true, name: true, price: true, provincial_price: true },
    })

    if (products.length !== productIds.length)
      return NextResponse.json({ error: 'One or more products not found.' }, { status: 400 })

    const productMap = new Map(products.map((p) => [p.id, p]))
    let total_amount = 0

    const orderItems = items.map((item: { product_id: string; quantity: number }) => {
      const product    = productMap.get(item.product_id)!
      const unit_price = Number(product.provincial_price) || Number(product.price)
      const subtotal   = unit_price * item.quantity
      total_amount    += subtotal
      return { product_id: item.product_id, quantity: item.quantity, unit_price, subtotal }
    })

    const stockId=await stockOwner(prisma,supplier.id)
    const stockErrors: string[] = []
    for (const item of items) {
      const inventoryItem = await prisma.inventory.findFirst({
        where: { owner_id: stockId, product_id: item.product_id },
        select: { quantity: true, reserved_quantity: true },
      })
      const available = Math.max(0, (inventoryItem?.quantity || 0) - (inventoryItem?.reserved_quantity || 0))
      if (available < item.quantity) {
        const product = productMap.get(item.product_id)
        stockErrors.push(
          supplier.level === 'Admin'
            ? `The requested quantity of "${product?.name || item.product_id}" is currently unavailable. Please reduce the quantity or contact Hiroma.`
            : `Insufficient stock for "${product?.name || item.product_id}": requested ${item.quantity}, available ${available}`
        )
      }
    }
    if (stockErrors.length > 0) {
      return NextResponse.json({
        error: `Stock validation failed:\n${stockErrors.join('\n')}`,
      }, { status: 400 })
    }

    const { result: order, replayed } = await prisma.$transaction(async (tx) => {
      const previous = await lockRequestReceipt(tx, request)
      if (previous) return { result: previous, replayed: true as const }
      const currentSupplier = await resolveOrderingSupplier(tx, user.id, 'provincial')
      if (currentSupplier?.id !== supplier.id) throw new OrderingSupplierChangedError()
      await reserveOrderStock(tx, stockId, items)
      const created = await tx.order.create({ data: {
        buyer_id:            user.id,
        seller_id:           supplier.id,
        order_type,
        status:              'pending',
        total_amount,
        is_cross_purchase:   false,
        notes:               notes?.trim() || null,
        payment_method:      payment_method || 'cash',
        payment_reference:   payment_reference?.trim() || null,
        payment_status:      'unpaid',
        items:               { create: orderItems },
      },
      select: { id: true, status: true, total_amount: true, created_at: true },
      })
      await reserveOrderReplacements(tx, created.id, user.actor_id || user.id, replacementSelection)
      const recipients = supplier.level === 'Admin'
        ? await tx.user.findMany({ where: { role: 'admin' }, select: { id: true } })
        : [{ id: supplier.id }]
      await tx.notification.createMany({ data: recipients.map((recipient) => ({
        user_id: recipient.id,
        type: 'order_pending',
        title: 'New pending order',
        message: `${user.full_name || user.username} placed a Provincial Distributor order worth ₱${total_amount.toLocaleString('en-PH', { minimumFractionDigits: 2 })}.`,
        amount: total_amount,
        entity_type: 'order',
        entity_id: created.id,
        action_url: supplier.level === 'Admin' ? '/dashboard/admin/orders' : '/dashboard/regional/orders',
      })) })
      await saveRequestReceipt(tx, request, created)
      return { result: created, replayed: false as const }
    })
    if (replayed) return NextResponse.json({ success: true, order })
    return NextResponse.json({
      success: true,
      message: `Order placed to ${supplier.level} — ${supplier.full_name}.`,
      order, supplier,
    })
  } catch (error) {
    if (error instanceof RequestReceiptError) return NextResponse.json({ error: error.message }, { status: error.status })
    const replacementError = orderReplacementError(error)
    if (replacementError) return NextResponse.json({ error: replacementError }, { status: 409 })
    if (error instanceof OrderingSupplierChangedError) return NextResponse.json({ error: error.message }, { status: 409 })
    if (error instanceof InsufficientStockError)
      return NextResponse.json({ error: 'Insufficient available stock. Another order may have reserved it.' }, { status: 409 })
    console.error('[PROVINCIAL ORDERS POST ERROR]', error)
    return NextResponse.json({ error: 'Something went wrong.' }, { status: 500 })
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const user = await getCurrentUser()
    if (!user || user.role !== 'provincial') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const { order_id, status, payment_status, cancellation_reason } = await req.json()
    const allowed = ['pending', 'processing', 'delivered', 'cancelled']

    if (!order_id || (!status && !payment_status))
      return NextResponse.json({ error: 'Invalid request.' }, { status: 400 })

    if (status && !allowed.includes(status))
      return NextResponse.json({ error: 'Invalid status.' }, { status: 400 })
    if (payment_status && !isAllowedOrderPaymentStatus(payment_status))
      return NextResponse.json({ error: 'Invalid payment status.' }, { status: 400 })

    const order = await prisma.order.findFirst({
      where: {
        id: order_id,
        OR: [
          { seller_id: user.id, buyer: { role: 'city' } },
          { buyer_id: user.id, status: 'pending' },
        ],
      },
      include: { items: true },
    })

    if (!order) return NextResponse.json({ error: 'Order not found.' }, { status: 404 })
    if (payment_status && !canUpdateOrderPaymentStatus(user.id, order))
      return NextResponse.json({ error: 'Only the seller can confirm payment.' }, { status: 403 })
    // Allow payment_status updates on finalized orders
    if ((order.status === 'delivered' || order.status === 'cancelled') && status)
      return NextResponse.json({ error: 'Order already finalized.' }, { status: 400 })
    if (order.buyer_id === user.id && order.seller_id !== user.id && status && status !== 'cancelled')
      return NextResponse.json({ error: 'You can only cancel your own orders.' }, { status: 403 })

    const updated = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('hiroma.order_actor', ${user.actor_id || user.id}, true)`
      if (status) {
        const claimed = await tx.order.updateMany({
          where: { id: order_id, status: order.status },
          data: {
            status,
            ...(payment_status && { payment_status }),
            ...(status === 'cancelled' && buildOrderCancellationEvidence(user, cancellation_reason, 'provincial')),
          },
        })
        if (claimed.count !== 1) throw new Error('ORDER_ALREADY_TRANSITIONED')
      } else {
        await tx.order.update({ where: { id: order_id }, data: {
          ...(status         && { status }),
          ...(payment_status && { payment_status }),
        } })
      }

      if (status === 'delivered') {
        await finalizeReservedStock(tx, order.seller_id, order.items)
        for (const item of order.items) {
          await tx.inventory.upsert({
            where: { owner_id_product_id: { owner_id: order.buyer_id, product_id: item.product_id } },
            update: { quantity: { increment: item.quantity } },
            create: { owner_id: order.buyer_id, product_id: item.product_id, quantity: item.quantity, low_stock_threshold: 10 },
          })
        }
      } else if (status === 'cancelled') {
        await releaseOrderStock(tx, order.seller_id, order.items)
      }
      return tx.order.findUniqueOrThrow({ where: { id: order_id } })
    })

    return NextResponse.json({ success: true, order: updated })
  } catch (error) {
    const replacementError = orderReplacementError(error)
    if (replacementError) return NextResponse.json({ error: replacementError }, { status: 409 })
    console.error('[PROVINCIAL ORDERS PATCH ERROR]', error)
    return NextResponse.json({ error: 'Something went wrong.' }, { status: 500 })
  }
}
