import {bottleCount,resellerMinimum} from '@/app/lib/resellerMinimum'
import {lookupDigitalId} from '../../loyalty-pos/checkout'
import {settlementOrigin} from '@/app/lib/v3Stage'
import {StarterUnavailable,starterPricing,loadPerBottle} from '@/app/lib/starterPricing'
import { randomUUID } from 'node:crypto'
import { availableLoad, chargeCityLoad, LoadConflict, shortfall } from '@/app/lib/cityLoad'
import {memberActivation,activationCheckout} from '@/app/lib/memberActivation'
import { NextRequest, NextResponse } from 'next/server'
import { getCurrentUser } from '@/app/lib/auth'
import prisma from '@/app/lib/prisma'
import { createAuditLog, formatMemberId, getClientInfo } from '@/app/lib/auditLog'
import {
  processDeliveredProductBinaryOrder,
  reportPendingProductBinarySettlement,
} from '@/app/lib/productBinary'
import {
  consumeWalkInScanProof,
  InvalidWalkInScanProofError,
  issueWalkInScanProof,
} from '@/app/lib/walkInScanProof'
import { consumeAvailableStock, InsufficientStockError } from '@/app/lib/inventoryReservation'
import { recordInventoryOutEvents } from '@/app/lib/inventoryEvent'

// ── GET resellers under this city distributor ──
export async function GET(req: NextRequest) {
  try {
    const user = await getCurrentUser()
    if (!user || user.role !== 'city') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const { searchParams } = req.nextUrl
    const search = searchParams.get('search') || ''
    const memberId = searchParams.get('member_id')?.trim().toUpperCase() || ''

    const username=searchParams.get('username')?.trim().replace(/^@/,'')
    if (memberId) {
      if (!/^HRM-\d{4}-\d{6}$/.test(memberId)) {
        return NextResponse.json({ error: 'Invalid Hiroma Member ID.' }, { status: 400 })
      }
      const origin=settlementOrigin()
      const unified=origin && req.headers.get('x-hiroma-scan')==='digital-id'
      const reseller = await prisma.user.findFirst({
        where: {
          member_id: memberId,
          ...(username?{username:{equals:username,mode:'insensitive' as const}}:{}),
          role: 'reseller', ...(unified?{}:{NOT:{id:{startsWith:'v3_'}}}),
          status: 'active',
        },
        select: {
          id: true,
          full_name: true,
          username: true,
          member_id: true,
        },
      })
      if (!reseller) {
        return NextResponse.json({ error: 'No active account matches this Digital ID.' }, { status: 404 })
      }
      if(reseller.id.startsWith('v3_')){
        if(!unified||!origin||req.headers.get('host')!==new URL(origin).host||
          (req.headers.has('origin')&&req.headers.get('origin')!==origin)||
          user.is_staff||user.actor_id||user.is_admin_delegate)
          return NextResponse.json({error:'Sign in as the City or Branch owner to verify this Digital ID.'},{status:403})
        return await lookupDigitalId(memberId,user.id,origin,username)
      }
      const state=await memberActivation(prisma,reseller.id)
      const pending=!!state && !state.activated_at
      const outlet = await prisma.distributorProfile.findFirst({where:{user_id:user.id,is_active:true},select:{dist_level:true}})
      if (!outlet || !['branch','city'].includes(outlet.dist_level)) return NextResponse.json({error:'Active outlet required.'},{status:403})
      const load = pending && outlet.dist_level==='city' ? await availableLoad(prisma,user.id) : null
      const rate=load===null?null:await loadPerBottle(prisma)
      if (load!==null && rate!==null && load<rate) return NextResponse.json({error:shortfall(load,rate)},{status:409})
      const proof = await issueWalkInScanProof(prisma, user.id, reseller.id)
      return NextResponse.json({
        reseller:{...reseller,pending,load,rate,minimum:pending?1:await resellerMinimum(prisma)},
        scan_proof: proof.token,
        scan_proof_expires_at: proof.expiresAt.toISOString(),
      },{headers:{'Cache-Control':'private, no-store'}})
    }

    if(user.is_staff && !user.permissions?.includes("orders")) return NextResponse.json({error:"Member ID required."},{status:403})
    const resellers = await prisma.user.findMany({
      where: {
        role:       'reseller',
        status:     'active',
        ...(search && {
          OR: [
            { full_name: { contains: search, mode: 'insensitive' } },
            { username:  { contains: search, mode: 'insensitive' } },
          ],
        }),
      },
      select: {
        id:        true,
        full_name: true,
        username:  true,
        member_id: true,
      },
      orderBy: { full_name: 'asc' },
      take: 30,
    })

    return NextResponse.json({ resellers })
  } catch (error) {
    if(error instanceof StarterUnavailable) return Response.json({error:error.message},{status:409})
    console.error('[CITY RESELLER ORDER GET ERROR]', error)
    return NextResponse.json({ error: 'Something went wrong.' }, { status: 500 })
  }
}

// ── POST create an order on behalf of a reseller ──
export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser()
    if (!user || user.role !== 'city') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const { reseller_id, scan_proof, customer_name, notes, cash_received, expected_total, expected_load_rate, items } = await req.json()
    const isNonMemberSale = !reseller_id
    if (!items || !Array.isArray(items) || items.length === 0)
      return NextResponse.json({ error: 'Order must have at least one item.' }, { status: 400 })
    if (items.some((item: { product_id?: string; quantity?: number }) =>
      !item.product_id || !Number.isInteger(item.quantity) || Number(item.quantity) <= 0
    )) {
      return NextResponse.json({ error: 'Each order item must have a valid product and positive whole-number quantity.' }, { status: 400 })
    }
    const uniqueProductIds = new Set(items.map((item: { product_id: string }) => item.product_id))
    if (uniqueProductIds.size !== items.length) {
      return NextResponse.json({ error: 'Duplicate products are not allowed in one order.' }, { status: 400 })
    }
    // Validate reseller belongs to this city distributor
    const reseller = reseller_id ? await prisma.user.findFirst({
      where: { id: reseller_id, role: 'reseller', NOT: { id: { startsWith: 'v3_' } }, status: 'active' },
      select: { id: true, full_name: true, username: true },
    }) : null

    if (reseller_id && !reseller)
      return NextResponse.json({ error: 'Reseller not found or inactive.' }, { status: 404 })

    // Validate products and check city dist inventory
    const productIds = items.map((i: { product_id: string }) => i.product_id)
    const sellerProfile = await prisma.distributorProfile.findUnique({
      where: { user_id: user.id },
      select: { dist_level: true },
    })
    const isBranch = sellerProfile?.dist_level === 'branch'
    const activation=reseller ? await memberActivation(prisma,reseller.id) : null
    const pending=activation && !activation.activated_at
    const hold=activationCheckout(activation,isBranch || sellerProfile?.dist_level==='city',items)
    if(hold) return NextResponse.json({error:hold},{status:409})
    const products   = await prisma.product.findMany({
      where:  { id: { in: productIds }, is_active: true, ...(pending?{...await starterPricing(prisma),binary_eligible:true,pu_value:1}:{}) },
      select: {
        id: true, name: true, type:true, price: true, reseller_price: true,
        cost_price: true, city_price: true, branch_price: true,
      },
    })

    if (products.length !== productIds.length)
      return NextResponse.json({ error: 'One or more products not found.' }, { status: 400 })

    if(reseller && !isNonMemberSale && !pending){
      const count=bottleCount(items,products)
      const minimum=await resellerMinimum(prisma)
      if(count>0&&count<minimum)return NextResponse.json({error:`Reseller minimum is ${minimum} bottles.`},{status:409})
    }
    const productMap = new Map(products.map((p) => [p.id, p]))
    let total_amount = 0

    const orderItems = items.map((item: { product_id: string; quantity: number }) => {
      const product    = productMap.get(item.product_id)!
      const unit_price = pending || isNonMemberSale
        ? Number(product.price)
        : Number(product.reseller_price || product.price)
      const unit_acquisition_cost = isBranch
        ? Number(product.branch_price) || Number(product.cost_price)
        : Number(product.city_price) || Number(product.cost_price)
      const subtotal   = unit_price * item.quantity
      total_amount    += subtotal
      return { product_id: item.product_id, quantity: item.quantity, unit_price, unit_acquisition_cost, subtotal }
    })
    const cashReceived = Number(cash_received)
    const totalCents = Math.round(total_amount * 100)
    if(expected_total!==undefined && Math.round(expected_total*100)!==totalCents) {
      return NextResponse.json({error:'Pricing changed. Verify the member and review the cart again.'},{status:409})
    }
    const cashReceivedCents = Math.round(cashReceived * 100)
    if (!Number.isFinite(cashReceived) || cashReceived < 0 || cashReceivedCents < totalCents) {
      return NextResponse.json({
        error: 'Cash received must be equal to or greater than the order total.',
      }, { status: 400 })
    }
    const changeAmount = (cashReceivedCents - totalCents) / 100

    // Create order with city dist as seller, reseller as buyer
    // Mark as delivered immediately since city dist is handing it over in person
    console.log('[WALK-IN] Creating order for reseller:', reseller_id, 'from city dist:', user.id)
    // ── Validate seller has sufficient inventory for all items ──
    const stockErrors: Array<{ product_id: string; product_name: string; requested: number; available: number; shortage: number }> = []
    for (const item of items) {
      const inventoryItem = await prisma.inventory.findFirst({
        where: { owner_id: user.id, product_id: item.product_id },
        select: { quantity: true, reserved_quantity: true },
      })
      const available = Math.max(0, (inventoryItem?.quantity || 0) - (inventoryItem?.reserved_quantity || 0))
      if (available < item.quantity) {
        const product = productMap.get(item.product_id)
        stockErrors.push({ product_id: item.product_id, product_name: product?.name || 'Selected product', requested: item.quantity, available, shortage: item.quantity - available })
      }
    }
    if (stockErrors.length > 0) {
      return NextResponse.json({
        error: stockErrors.length === 1
          ? `Only ${stockErrors[0].available} unit${stockErrors[0].available === 1 ? '' : 's'} of ${stockErrors[0].product_name} are available. Reduce the cart quantity by ${stockErrors[0].shortage}.`
          : 'Some cart quantities exceed the available stock. Review the highlighted products and reduce their quantities.',
        code: 'INSUFFICIENT_STOCK', stock_errors: stockErrors,
      }, { status: 409 })
    }

    const orderId=randomUUID()
    const order = await prisma.$transaction(async (tx) => {
      if (!isNonMemberSale) {
        await consumeWalkInScanProof(tx, String(scan_proof || ''), user.id, reseller_id)
      }
      if(pending && !isBranch) {
        const current=await starterPricing(tx)
        if(expected_load_rate!==current.price-current.reseller_price)
          throw new LoadConflict('The load rate changed. Verify the member again before taking payment.')
        if(products.some(p=>Number(p.price)!==current.price || Number(p.city_price)!==current.city_price || Number(p.reseller_price)!==current.reseller_price)) throw new LoadConflict('Ask Admin to review activation product pricing.')
        await chargeCityLoad(tx,user.id,user.actor_id||user.id,reseller_id,orderId,scan_proof,orderItems.reduce((sum,i)=>sum+i.quantity,0))
      }
      await consumeAvailableStock(tx, user.id, orderItems)
      const newOrder = await tx.order.create({
        data: {
          id: orderId,
          buyer_id:          reseller_id || user.id,
          seller_id:         user.id,
          order_type: 'offline', fulfillment_method: 'walk_in',
          status:            'delivered',
          total_amount,
          delivered_at:      new Date(),
          is_cross_purchase: false,
          is_non_member_sale: isNonMemberSale,
          customer_name:     isNonMemberSale ? String(customer_name || '').trim() || 'Walk-in Customer' : null,
          payment_method:    'cash',
          payment_status:    'paid',
          paid_at:            new Date(),
          payment_reference: `Cash received: ${cashReceived.toFixed(2)}; Change: ${changeAmount.toFixed(2)}`,
          notes:             notes?.trim() || null,
          items:             { create: orderItems },
        },
        select: {
          id: true, order_number: true, status: true, total_amount: true, created_at: true,
          buyer: { select: { full_name: true, username: true } },
        },
      })

      await recordInventoryOutEvents(tx, {
        ownerId: user.id,
        actorId: user.id,
        actorName: user.full_name || user.username || 'City Distributor',
        eventType: isNonMemberSale ? 'non_member_srp_sale' : 'reseller_repeat_order',
        referenceType: 'order',
        referenceId: newOrder.id,
        reason: isNonMemberSale
          ? `Non-member / SRP walk-in sale to ${String(customer_name || '').trim() || 'Walk-in Customer'}`
          : `Reseller repeat order delivered to ${reseller?.full_name || reseller?.username || reseller_id}`,
        items: orderItems.map((item) => ({ product_id: item.product_id, quantity: item.quantity, unit_cost: item.unit_acquisition_cost })),
        metadata: { order_number: newOrder.order_number, sale_channel: isNonMemberSale ? 'non_member_srp' : 'reseller_repeat_order' },
      })

      // Credit reseller inventory immediately
      for (const item of orderItems) {
        if (!isNonMemberSale) {
          await tx.inventory.upsert({
            where: {
              owner_id_product_id: {
                owner_id:   reseller_id,
                product_id: item.product_id,
              },
            },
            update: { quantity: { increment: item.quantity } },
            create: {
              owner_id:            reseller_id,
              product_id:          item.product_id,
              quantity:            item.quantity,
              low_stock_threshold: 5,
            },
          })
        }
      }

      // Capture paid delivery before the deferred load-to-stamp foreign key runs.
      if(pending && !isBranch) await tx.$executeRaw`SET CONSTRAINTS orders_qualify_product_binary IMMEDIATE`
      return newOrder
    })

    let rewardsPending = false
    let rewardsWarning: string | undefined

    // Trigger product binary points AFTER transaction completes
    // so the order is committed before we check quantities
    if (!isNonMemberSale) try {
      // This idempotent processor exclusively owns Personal PU, rank, and
      // Product Binary pairing from the database-authored paid-order snapshot.
      await processDeliveredProductBinaryOrder(order.id)
    } catch (pointsError) {
      rewardsPending = true
      rewardsWarning = reportPendingProductBinarySettlement(order.id, pointsError, {
        id: user.actor_id || user.id,
        name: user.full_name || user.username,
        role: user.is_staff ? 'staff' : user.role,
      }).rewards_warning
      console.error('[WALK-IN POINTS ERROR]', pointsError)
      // The order remains valid; the durable settlement job retries rewards.
    }

    console.log('[WALK-IN ORDER] Created:', {
      order_id:    order.id,
      buyer_id:    reseller_id || 'non-member',
      seller_id:   user.id,
      total:       order.total_amount,
      status:      order.status,
    })

    const { ip_address, device } = getClientInfo(req)
    createAuditLog({
      user_id: user.actor_id || user.id,
      user_name: user.full_name || user.username,
      user_role: user.is_staff ? 'staff' : user.role,
      member_id: formatMemberId(user.actor_id || user.id, user.is_staff ? 'staff' : user.role),
      activity_type: 'walk_in_order_created',
      category: 'order',
      description: `${isNonMemberSale ? 'Non-member' : 'Reseller'} walk-in order created — ₱${Number(order.total_amount).toFixed(2)}`,
      metadata: {
        order_id: order.id,
        buyer_id: reseller_id || null,
        customer_name: reseller?.full_name || String(customer_name || '').trim() || 'Walk-in Customer',
        pricing: pending || isNonMemberSale ? 'srp' : 'reseller_price',
        payment_method: 'cash',
        payment_status: 'paid',
        cash_received: cashReceived,
        change_amount: changeAmount,
        owner_id: user.id,
        performed_by_staff: Boolean(user.is_staff),
        rewards_pending: rewardsPending,
      },
      ip_address,
      device,
      status: 'completed',
    })

    return NextResponse.json({
      success: true,
      message: `Order created for ${reseller?.full_name || String(customer_name || '').trim() || 'Walk-in Customer'} and marked as delivered.`,
      order,
      payment: {
        status: 'paid',
        cash_received: cashReceived,
        change_amount: changeAmount,
      },
      rewards_pending: rewardsPending,
      ...(rewardsWarning ? { rewards_warning: rewardsWarning } : {}),
    })
  } catch (error) {
    if(error instanceof StarterUnavailable) return Response.json({error:error.message},{status:409})
    if(error instanceof LoadConflict) return NextResponse.json({error:error.message},{status:409})
    if (error instanceof InvalidWalkInScanProofError) {
      return NextResponse.json({ error: error.message }, { status: 403 })
    }
    if (error instanceof InsufficientStockError) {
      return NextResponse.json({ error: 'Insufficient available stock. Pending orders may have reserved the remaining quantity.' }, { status: 409 })
    }
    console.error('[CITY RESELLER ORDER POST ERROR]', error)
    return NextResponse.json({ error: 'Unable to confirm checkout. Check the order and wallet history before starting another sale.' }, { status: 500 })
  }
}
