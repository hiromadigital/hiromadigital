import type {NextRequest} from 'next/server'
import type {JWTPayload} from '@/app/lib/auth'
import {withAdminActivity} from '@/app/lib/adminActivity'
import {createRequiredAuditLog,getClientInfo} from '@/app/lib/auditLog'
import {resellerMinimum} from '@/app/lib/resellerMinimum'
import {settlementOrigin} from '@/app/lib/v3Stage'
import {verifyResellerSecurityPin,isSensitiveResellerPinAccepted,getSensitiveResellerPinFailure,isValidSecurityPin} from '@/app/lib/resellerSecurityPin'
import { Prisma } from '@prisma/client'
import { getCurrentUser } from '@/app/lib/auth'
import prisma from '@/app/lib/prisma'

function owner(user:JWTPayload){
  return user.role==='admin'&&!user.is_staff&&!user.is_admin_delegate&&!user.actor_id
}

export async function GET(request: Request) {
  const user = await getCurrentUser()
  if (user?.role !== 'admin') return Response.json({}, {status:403})
  const params = new URL(request.url).searchParams
  const search = (params.get('search') || '').trim().slice(0,100)
  const page = Math.max(1, Math.min(1000000, Math.trunc(Number(params.get('page'))) || 1))
  const size = 20
  const base = Prisma.sql`FROM users u LEFT JOIN v3_memberships m ON m.user_id=u.id
    LEFT JOIN v3_referrals r ON r.user_id=u.id LEFT JOIN users s ON s.id=r.sponsor_id
    WHERE u.role='reseller' AND left(u.id,3)='v3_'
    AND (m.approved_tier IS NULL OR m.approved_at IS NULL OR m.approved_at>now())`
  const filter = search ? Prisma.sql`AND strpos(lower(concat_ws(' ',u.full_name,u.username,u.member_id,s.username)),lower(${search}))>0` : Prisma.empty
  const [counts,members,settings] = await prisma.$transaction([
    prisma.$queryRaw<{total:number;unlocked:number;matches:number}[]>`
      SELECT count(*)::int total, count(*) FILTER(WHERE m.verified_bottles>=5)::int unlocked,
      count(*) FILTER(WHERE true ${filter})::int matches ${base}`,
    prisma.$queryRaw`SELECT u.member_id,u.full_name,u.username,u.status,u.created_at,
      (m.user_id IS NOT NULL AND m.approved_tier IS NULL AND r.user_id IS NOT NULL AND u.status='active'
       AND NOT u.login_disabled AND NOT EXISTS (SELECT FROM starter_requests sr WHERE sr.buyer=u.id AND sr.state IN ('pending','preparing','ready'))
       AND NOT EXISTS (SELECT FROM v3_sale_submissions t WHERE t.buyer_id=u.id AND t.approved IS NULL)) AS eligible,
      coalesce(m.verified_bottles,0)::int bottles,s.username sponsor
      ${base} ${filter} ORDER BY u.created_at DESC,u.id LIMIT ${size} OFFSET ${(page-1)*size}`,
    prisma.$queryRaw<{minimum:number}[]>`SELECT minimum FROM v3_reseller_settings`,
  ],{isolationLevel:'RepeatableRead'})
  return Response.json({...counts[0],members,size,canUpgrade:owner(user),minimum:settings[0]?.minimum},{headers:{'Cache-Control':'private, no-store'}})
}

export async function POST(req:NextRequest){
  const reject=(error:string,status:number)=>Response.json({error},{status})
  const origin=settlementOrigin(process.env,true)
  if(!origin||req.headers.get('host')!==new URL(origin).host||req.headers.get('origin')!==origin||
     !req.headers.get('content-type')?.startsWith('application/json'))return reject('Use the Admin portal.',403)
  const user=await getCurrentUser()
  if(!user||!owner(user))return reject('Admin owner access required.',403)
  const body=await req.json().catch(()=>null)
  const downgrade=body?.action==='downgrade'
  if((!downgrade&&body?.action!=='upgrade')||body.confirmed!==true||
     (downgrade&&(typeof body.stamp!=='string'||!body.stamp||body.stamp.length>40))||typeof body.member_id!=='string'||!body.member_id||typeof body.username!=='string'||
     !Number.isSafeInteger(body.bottles)||body.bottles<0||(!downgrade&&!Number.isInteger(body.minimum))||!isValidSecurityPin(body.pin))
    return reject('Check the member and enter your six-digit Admin Security PIN.',400)
  return withAdminActivity(req,async()=>{
    const check=await verifyResellerSecurityPin(user.id,body.pin)
    if(!isSensitiveResellerPinAccepted(check)){
      const failure=getSensitiveResellerPinFailure(check)
      return reject(failure.error,failure.status)
    }
    const result=await prisma.$transaction(async tx=>{
      if(downgrade){
        const [row]=await tx.$queryRaw<{previous:{id:string;approved_at:string;approved_by:string|null;returning_authorization:string|null}|null}[]>`
          SELECT public.v3_admin_downgrade_reseller(${user.id},${body.member_id},${body.username},${body.bottles}::integer,${body.stamp}) AS previous`
        if(!row?.previous?.id)return null
        await createRequiredAuditLog(tx,{user_id:user.id,user_name:user.full_name,user_role:'admin',category:'admin',
          activity_type:'reseller_returned_to_membership',description:'Admin restored member access and purchase-based pricing.',
          status:'completed',risk_level:'high',...getClientInfo(req),
          metadata:{target_id:row.previous.id,member_id:body.member_id,verified_bottles:body.bottles,previous:row.previous,approved_tier:null}})
        return row.previous.id
      }
      await tx.$queryRaw`SELECT u.id FROM users u WHERE u.member_id=${body.member_id} FOR UPDATE OF u`
      const active=await tx.$queryRaw<unknown[]>`SELECT 1 FROM starter_requests r JOIN users u ON u.id=r.buyer WHERE u.member_id=${body.member_id} AND r.state IN ('pending','preparing','ready')`
      if(active.length)return null
      const minimum=await resellerMinimum(tx)
      if(minimum!==body.minimum)return null
      const [row]=await tx.$queryRaw<{target:string|null}[]>`
        SELECT public.v3_admin_upgrade_reseller(${user.id},${body.member_id},${body.username},${body.bottles}::integer) AS target`
      if(!row?.target)return null
      await createRequiredAuditLog(tx,{user_id:user.id,user_name:user.full_name,user_role:'admin',category:'admin',
        activity_type:'member_upgraded_to_reseller',description:'Admin approved a member for reseller pricing.',
        status:'completed',risk_level:'high',...getClientInfo(req),
        metadata:{target_id:row.target,member_id:body.member_id,verified_bottles:body.bottles,minimum,approved_tier:'reseller'}})
      return row.target
    })
    if(!result)return reject(downgrade?'Refresh the account and check for open orders or pending receipts.':'Account or pricing changed. Refresh and check the member before trying again.',409)
    return Response.json({ok:true})
  })
}
