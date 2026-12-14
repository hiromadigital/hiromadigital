import {Prisma} from '@prisma/client'
import {getCurrentUser} from '@/app/lib/auth'
import prisma from '@/app/lib/prisma'
import {previewOrigin} from '@/app/lib/v3Stage'
import {proposedPrices} from '@/app/lib/v3Membership'
import {outlets,ownerIds,type Stock, type PreviewOrder} from '@/app/lib/v3Shop'
export {PUT} from './proof'
import {formatAddress,previewPartner} from '@/app/lib/v3Fulfillment'
import {checkoutDetails} from '@/app/lib/v3Checkout'
import {parsePickupSchedule,InvalidPickupScheduleError} from '@/app/lib/pickupSchedule'

async function member() {
  if (!previewOrigin()) return
  const user = await getCurrentUser()
  if (user?.id.startsWith('v3_') && user.role === 'reseller' && !user.is_staff) return user.id
}

export async function GET(req:Request) {
  const id = await member()
  if (!id) return new Response(null,{status:403})
  const outlet=new URL(req.url).searchParams.get('outlet')
  if(outlet!==null){
    const owner=ownerIds[outlets.indexOf(outlet)]
    if(!owner)return new Response(null,{status:400})
    const rows=await prisma.$queryRaw<Stock[]>`
      SELECT p.id,p.name,i.quantity-i.reserved_quantity AS available
      FROM inventory i JOIN products p ON p.id=i.product_id
      WHERE i.owner_id=${owner} AND i.quantity>i.reserved_quantity
      AND p.type='physical' AND p.is_active ORDER BY p.name,p.id`
    return Response.json(rows,{headers:{'Cache-Control':'private, no-store'}})
  }
  const orders = await prisma.$queryRaw<PreviewOrder[]>`
    SELECT request_id, scent, quantity, outlet, unit_price, created_at, delivery_address, pickup_scheduled_at,
      payment_method,recipient_name,recipient_mobile,fulfillment_notes,
      (SELECT paid_at FROM v3_preview_proofs p WHERE p.member_id=o.member_id AND p.request_id=o.request_id) AS proof_at,
      EXISTS(SELECT FROM v3_preview_receipts r WHERE r.member_id=o.member_id AND r.request_id=o.request_id) AS settled,
      EXISTS(SELECT FROM v3_preview_receipts r WHERE r.member_id=o.member_id AND r.request_id=o.request_id AND r.reversed_at IS NOT NULL) AS reversed
    FROM v3_preview_orders o
    WHERE member_id=${id} ORDER BY created_at DESC LIMIT 50`
  return Response.json(orders,{headers:{'Cache-Control':'private, no-store'}})
}

export async function POST(req: Request) {
  const id = await member()
  if (!id || req.headers.get('origin') !== previewOrigin()) return new Response(null,{status:403})
  const {requestId, outlet, productId, quantity, price, destination, method, schedule,payment,name,mobile,notes} = await req.json().catch(()=>null) ?? {}
  const owner=ownerIds[outlets.indexOf(outlet)]
  if (typeof requestId !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(requestId)
    || !owner || typeof productId!=='string'|| !Number.isSafeInteger(quantity)||quantity<1||quantity>10|| !Number.isSafeInteger(price)) return new Response(null,{status:400})
  const invalid=(error:string)=>Response.json({error},{status:400})
  const pickup=outlet!==outlets[2]
  if(method!==(pickup?'partner_pickup':'nationwide_delivery')||(!pickup&&schedule!==null))
    return invalid('Choose the correct outlet for your delivery method.')
  let address=formatAddress(destination?.location)
  if(!destination?.location && typeof destination?.label==='string' && destination.label.length<=600){
    const [saved]=await prisma.$queryRaw<{valid:boolean}[]>`
      SELECT true AS valid WHERE EXISTS (SELECT FROM users WHERE id=${id} AND trim(address)=${destination.label})
      OR EXISTS (SELECT FROM v3_preview_orders WHERE member_id=${id} AND delivery_address=${destination.label})`
    if(saved)address=destination.label
  }
  if(!address||address!==destination?.label)return invalid('Check your address and ZIP code.')
  const partner=previewPartner(address,destination.location)
  if(pickup && (partner===null || outlets[partner]!==outlet))return invalid('Check your pickup area or choose door-to-door delivery.')
  const details=checkoutDetails(outlet,payment,name,mobile,notes)
  if(details.error)return invalid(details.error)
  let pickupAt=null
  try{if(pickup)pickupAt=parsePickupSchedule(schedule)}
  catch(e){if(e instanceof InvalidPickupScheduleError)return invalid(e.message);throw e}
  try {
    await prisma.$executeRaw`
    INSERT INTO v3_preview_orders(member_id,request_id,product_id,scent,quantity,outlet,unit_price,delivery_address,pickup_scheduled_at,
      payment_method,recipient_name,recipient_mobile,fulfillment_notes)
    SELECT user_id,${requestId}::uuid,p.id,p.name,${quantity},${outlet},${price},${address},${pickupAt},
      ${details.payment},${details.recipient},${details.phone},${details.notes}
    FROM v3_memberships CROSS JOIN inventory i JOIN products p ON i.product_id=p.id
    WHERE user_id=${id} AND approved_tier IS DISTINCT FROM 'dealer' AND i.owner_id=${owner}
    AND p.id=${productId} AND p.is_active AND p.type='physical' AND i.quantity-i.reserved_quantity>=${quantity}
    AND (verified_bottles>=5 OR ${quantity}<=5-verified_bottles)
    AND ${price}=CASE WHEN approved_tier='reseller' THEN ${proposedPrices.reseller}
      WHEN verified_bottles>=5 THEN ${proposedPrices.loyalty} ELSE ${proposedPrices.retail} END
    ON CONFLICT DO NOTHING`
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.meta?.code === 'P3011') {
      return new Response(null,{status:409})
    }
    throw error
  }
  const [saved] = await prisma.$queryRaw<{ok:boolean}[]>`
    SELECT true AS ok FROM v3_preview_orders WHERE member_id=${id} AND request_id=${requestId}::uuid
    AND product_id=${productId} AND outlet=${outlet} AND quantity=${quantity} AND unit_price=${price}
    AND delivery_address=${address} AND pickup_scheduled_at IS NOT DISTINCT FROM ${pickupAt}::timestamptz
    AND payment_method=${details.payment} AND recipient_name IS NOT DISTINCT FROM ${details.recipient}::text
    AND recipient_mobile IS NOT DISTINCT FROM ${details.phone}::text AND fulfillment_notes IS NOT DISTINCT FROM ${details.notes}::text`
  return new Response(null,{status:saved ? 204 : 409})
}
