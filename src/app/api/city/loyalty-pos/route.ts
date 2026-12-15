import {randomUUID} from 'node:crypto'
import {getCurrentUser} from '@/app/lib/auth'
import prisma from '@/app/lib/prisma'
import {checkout} from './checkout'
import {previewOrigin,settlementOrigin} from '@/app/lib/v3Stage'
import {ownerIds,outlets} from '@/app/lib/v3Shop'
import {posLookup,posTerms} from '@/app/lib/v3Pos'
import {hashWalkInScanProof,issueWalkInScanProof,consumeWalkInScanProof} from '@/app/lib/walkInScanProof'

const fail=(error:string,status=409)=>Response.json({error},{status})
class Conflict extends Error {}

export async function POST(req:Request){
  const origin=settlementOrigin()||previewOrigin()
  if(!origin||req.headers.get('origin')!==origin||req.headers.get('host')!==new URL(origin).host)
    return new Response(null,{status:403})
  const user=await getCurrentUser()
  if(settlementOrigin()){
    if(!user||user.role!=='city'||user.is_staff||user.actor_id||user.is_admin_delegate)return new Response(null,{status:403})
    return checkout(req,user.id,origin)
  }
  if(!user||user.role!=='city'||user.is_staff||!ownerIds.slice(0,2).includes(user.id))
    return new Response(null,{status:403})
  const owner=user.id,outlet=outlets[ownerIds.indexOf(owner)]
  const body=await req.json().catch(()=>null)
  if(body?.step==='lookup'){
    const key=typeof body.lookup==='string'&&posLookup(body.lookup)
    if(!key)return fail('Scan a Digital ID or enter the exact username.',400)
    const [member]=await prisma.$queryRaw<{id:string;username:string;member_id:string;count:number}[]>`
      SELECT u.id,u.username,u.member_id,m.verified_bottles AS count FROM users u
      JOIN v3_memberships m ON m.user_id=u.id JOIN v3_referrals r ON r.user_id=u.id
      WHERE (u.username=${key.username??null} OR u.member_id=${key.member_id??null})
      AND u.status='active' AND u.role='reseller' AND NOT u.login_disabled AND m.approved_tier IS NULL`
    if(!member?.id.startsWith('v3_'))return fail('No eligible registered or loyalty member found.',404)
    const stock=await prisma.$queryRaw`SELECT p.id,p.name,i.quantity-i.reserved_quantity AS available
      FROM inventory i JOIN products p ON p.id=i.product_id WHERE owner_id=${owner}
      AND i.quantity>i.reserved_quantity AND p.is_active AND p.type='physical'
      AND p.id IN ('preview_apollo','preview_hades','preview_circe','preview_athena') ORDER BY p.name`
    const [wallet]=owner==='preview_tacloban'?await prisma.$queryRaw<{balance:number}[]>`SELECT pesos::float8 balance FROM v3_city_balance WHERE owner_id=${owner}`:[]
    const proof=await issueWalkInScanProof(prisma,owner,member.id)
    return Response.json({username:member.username,member_id:member.member_id,count:member.count,
      balance:wallet?.balance,...posTerms(member.count),stock,proof:proof.token,outlet},{headers:{'Cache-Control':'no-store'}})
  }
  const {proof,product,quantity,price,memberId}=body??{}
  if(body?.step!=='complete'||body.paidAndHandedOver!==true||typeof proof!=='string'||!/^[\w-]{43}$/.test(proof)
    ||typeof product!=='string'||!['preview_apollo','preview_hades','preview_circe','preview_athena'].includes(product)
    ||typeof memberId!=='string'||!Number.isSafeInteger(quantity)||quantity<1||quantity>10||!Number.isSafeInteger(price))
    return fail('Check the member, bottle quantity and cash handover.',400)
  const hash=hashWalkInScanProof(proof)
  try{
    const result=await prisma.$transaction(async tx=>{
      const [member]=await tx.$queryRaw<{id:string;count:number}[]>`
        SELECT u.id,m.verified_bottles AS count FROM users u JOIN v3_memberships m ON m.user_id=u.id
        WHERE u.member_id=${memberId} AND u.status='active' AND NOT u.login_disabled
        AND u.role='reseller' AND m.approved_tier IS NULL FOR UPDATE OF m,u`
      if(!member?.id.startsWith('v3_'))throw new Conflict('Scan an active member again.')
      const [prior]=await tx.$queryRaw<{receipt:string;count:number;product:string;quantity:number;price:number}[]>`
        SELECT s.request_id::text receipt,s.verified_after count,o.product_id product,o.quantity,o.unit_price price
        FROM v3_pos_sales s JOIN v3_preview_orders o USING(member_id,request_id)
        WHERE s.owner_id=${owner} AND s.member_id=${member.id} AND s.proof_hash=${hash}`
      if(prior){
        if(prior.product!==product||prior.quantity!==quantity||prior.price!==price)throw new Conflict('Already recorded. Scan again for a new purchase.')
        return {...prior,replay:true}
      }
      const terms=posTerms(member.count)
      if(price!==terms.price||quantity>terms.limit)throw new Conflict('Loyalty pricing changed. Scan again and separate bottles beyond the fifth.')
      await consumeWalkInScanProof(tx,proof,owner,member.id)
      const receipt=randomUUID()
      const inserted=await tx.$executeRaw`INSERT INTO v3_preview_orders
        (member_id,request_id,product_id,scent,quantity,outlet,unit_price,payment_method,fulfillment_notes)
        SELECT ${member.id},${receipt}::uuid,id,name,${quantity},${outlet},${price},'cash_on_pickup','In-store POS'
        FROM products WHERE id=${product} AND type='physical' AND is_active`
      if(!inserted)throw new Conflict('Select an available scent.')
      // Staging triggers own stock, verified progress and simulated rewards in the same transaction.
      await tx.$executeRaw`INSERT INTO v3_preview_receipts(member_id,request_id,paid_at,completed_at)
        VALUES(${member.id},${receipt}::uuid,clock_timestamp(),clock_timestamp())`
      const count=member.count+quantity
      const saved=await tx.$executeRaw`INSERT INTO v3_pos_sales(request_id,member_id,owner_id,proof_hash,verified_after)
        SELECT ${receipt}::uuid,user_id,${owner},${hash},verified_bottles FROM v3_memberships
        WHERE user_id=${member.id} AND verified_bottles=${count}`
      if(!saved)throw new Conflict('Progress could not be verified.')
      return {receipt,count,price,quantity,product,replay:false}
    })
    return Response.json(result)
  }catch(e){
    if(e instanceof Error&&e.message.includes('V3_INSUFFICIENT_LOAD'))return fail('Insufficient City load. Request load before completing this sale.')
    if(e instanceof Conflict)return fail(e.message)
    return fail('Check purchase history and current stock before retrying. Your scan may have expired.')
  }
}
