import {NextRequest, NextResponse} from 'next/server'
import {Prisma} from '@prisma/client'
import {getCurrentUser} from './auth'
import prisma from './prisma'
import {headquarters} from './headquarters'
import {createRequiredAuditLog,getClientInfo} from './auditLog'
import {settlementOrigin} from './v3Stage'

export async function stockAccess(req:NextRequest,admin:boolean){
 const user=await getCurrentUser()
 const origin=settlementOrigin(process.env,admin)
 if(!user||user.role!==(admin?'admin':'city')||user.is_staff||user.actor_id||user.is_admin_delegate||
    !origin||new URL(origin).host!==req.headers.get('host')||(req.method!=='GET'&&req.headers.get('origin')!==origin))return
 const site=await headquarters(prisma)
 if(site&&(admin||user.id===site.id))return {site,user}
}
export async function receiveStock(req:NextRequest,admin:boolean){
  try {
    const access=await stockAccess(req,admin)
    if(!access)return NextResponse.json({error:'Only Admin and Sogod HQ may receive stock.'},{status:403})
    const {site,user}=access
    const { items, notes, source_type, source_reference } = await req.json()

    if (!items || !Array.isArray(items) || items.length === 0)
      return NextResponse.json({ error: 'items are required.' }, { status: 400 })

    const sourceType = typeof source_type === 'string' ? source_type.trim() : ''
    const sourceReference = typeof source_reference === 'string' ? source_reference.trim() : ''
    const sourceReferenceKey = sourceReference.replace(/\s+/g, ' ').toUpperCase()
    const receiptNotes = typeof notes === 'string' ? notes.trim() : ''
    if (!['production', 'supplier_purchase', 'approved_adjustment'].includes(sourceType)) {
      return NextResponse.json({ error: 'Select a valid stock source.' }, { status: 400 })
    }
    if (sourceReference.length < 3 || sourceReference.length > 120) {
      return NextResponse.json({ error: 'Source reference must be between 3 and 120 characters.' }, { status: 400 })
    }
    if (receiptNotes.length > 500 || (sourceType === 'approved_adjustment' && receiptNotes.length < 3)) {
      return NextResponse.json({ error: 'Approved adjustments require a reason; notes may not exceed 500 characters.' }, { status: 400 })
    }

    const normalizedItems = items.map((item: { product_id?: unknown; quantity?: unknown }) => ({
      product_id: typeof item.product_id === 'string' ? item.product_id : '',
      quantity: Number(item.quantity),
    }))
    const productIds = normalizedItems.map((item) => item.product_id)
    if (
      normalizedItems.some((item) =>
        !item.product_id || !Number.isSafeInteger(item.quantity) || item.quantity <= 0
      ) ||
      new Set(productIds).size !== productIds.length
    ) {
      return NextResponse.json(
        { error: 'Each product must appear once with a positive whole-number quantity.' },
        { status: 400 }
      )
    }

    const products   = await prisma.product.findMany({
      where:  { id: { in: productIds }, is_active: true, type:'physical' },
      select: { id: true, name: true, cost_price: true },
    })

    if (products.length !== productIds.length)
      return NextResponse.json({ error: 'One or more products not found.' }, { status: 400 })

    const actorId = user.actor_id || user.id
    const actorName = user.actor_name || user.full_name
    const totalUnits = normalizedItems.reduce((sum, item) => sum + item.quantity, 0)
    const receiptId = crypto.randomUUID()
    const receiptReference = `STK-${receiptId.slice(0, 8).toUpperCase()}`
    const productMap = new Map(products.map((product) => [product.id, product]))

    const existing=await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'hq-stock:'+sourceReferenceKey}))`
      const duplicate=await tx.adminStockReceipt.findFirst({where:{admin_id:site.company,source_reference_key:sourceReferenceKey}})
      if(duplicate)return duplicate.reference_number
      await tx.adminStockReceipt.create({
        data: {
          id: receiptId,
          reference_number: receiptReference,
          source_type: sourceType,
          source_reference: sourceReference,
          source_reference_key: sourceReferenceKey,
          admin_id: site.company,
          received_by_actor_id: actorId,
          total_units: totalUnits,
          notes: receiptNotes || null,
        },
      })
      for (const item of normalizedItems.sort((a,b)=>a.product_id.localeCompare(b.product_id))) {
        const inventory = await tx.inventory.upsert({
          where:  { owner_id_product_id: { owner_id: site.id, product_id: item.product_id } },
          update: { quantity: { increment: item.quantity } },
          create: {
            owner_id:            site.id,
            product_id:          item.product_id,
            quantity:            item.quantity,
            low_stock_threshold: 10,
          },
          select: { quantity: true },
        })
        await tx.inventoryAuditEvent.create({data:{
          owner_id:site.id,product_id:item.product_id,actor_id:actorId,actor_name_snapshot:actorName||user.username,
          event_type:'hq_stock_received',quantity_before:inventory.quantity-item.quantity,quantity_after:inventory.quantity,
          quantity_delta:item.quantity,reference_type:'stock_receipt',reference_id:receiptId,reason:sourceReference,
          unit_cost_snapshot:productMap.get(item.product_id)!.cost_price,
          total_value:Number(productMap.get(item.product_id)!.cost_price)*item.quantity,
          metadata:{receiptReference,sourceType,entered_from:user.role}
        }})
        await tx.adminStockReceiptItem.create({
          data: {
            receipt_id: receiptId,
            product_id: item.product_id,
            quantity: item.quantity,
            unit_cost: Number(productMap.get(item.product_id)!.cost_price),
            stock_before: inventory.quantity - item.quantity,
            stock_after: inventory.quantity,
          },
        })
      }
      await createRequiredAuditLog(tx, {
        user_id: actorId,
        user_name: actorName,
        user_role: user.role,
        activity_type: 'admin_stock_received',
        category: 'product',
        description: `Recorded ${totalUnits} unit(s) entering shared Sogod HQ custody from ${sourceType}.`,
        metadata: {
          owner_admin_id: site.company,
          receipt_id: receiptId,
          reference_number: receiptReference,
          source_type: sourceType,
          source_reference: sourceReference,
          total_units: totalUnits,
          items: normalizedItems,
          notes: receiptNotes || null,
        },
        ...getClientInfo(req),
      })
    })

    if(existing)return NextResponse.json({error:'Already recorded as '+existing+'. No stock added.'},{status:409})
    return NextResponse.json({
      success: true,
      reference_number: receiptReference,
      message: `Stock receipt ${receiptReference} recorded for ${normalizedItems.length} product(s).`,
    })
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      return NextResponse.json({ error: 'This stock source reference was already recorded.' }, { status: 409 })
    }
    console.error('[ADMIN INVENTORY PUT ERROR]', error)
    return NextResponse.json({ error: 'Something went wrong.' }, { status: 500 })
  }

}
