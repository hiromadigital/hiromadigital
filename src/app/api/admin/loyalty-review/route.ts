import {scheduleRewardSms,rewardSmsEnabled} from '@/app/lib/rewardSms'
import type {NextRequest} from 'next/server'
import {getCurrentUser} from '@/app/lib/auth'
import {withAdminActivity} from '@/app/lib/adminActivity'
import {settlementOrigin} from '@/app/lib/v3Stage'
import prisma from '@/app/lib/prisma'

async function reviewer(req:NextRequest){
 const origin=settlementOrigin(process.env,true)
 if(!origin||req.headers.get('host')!==new URL(origin).host||req.headers.get('origin')!==origin)return
 const user=await getCurrentUser()
 if(user?.role==='admin'&&!user.actor_id&&!user.is_staff&&!user.is_admin_delegate)return user.id
}
export async function POST(req:NextRequest){
 const id=await reviewer(req)
 if(!id)return new Response(null,{status:403})
 return withAdminActivity(req,async()=>{
  const b=await req.json().catch(()=>null)
  if(b?.step==='recent'){
   const rows=await prisma.$queryRaw`SELECT sms.status sms_status,${rewardSmsEnabled()}::boolean sms_enabled,r.payment_ref,r.units,r.affiliate,r.sponsor_override,r.nationwide_pool,
    r.load_debit::int,r.settled_at,o.username outlet,u.username buyer,a.username sponsor
    FROM v3_retail_receipts r JOIN users o ON o.id=r.outlet_id JOIN users u ON u.id=r.member_id
    JOIN users a ON a.id=r.sponsor_id LEFT JOIN v3_sale_submissions sale ON sale.payment_ref=r.payment_ref
    LEFT JOIN v3_reward_sms sms ON sms.ticket=sale.ticket ORDER BY r.settled_at DESC LIMIT 50`
   return Response.json(rows,{headers:{'Cache-Control':'private, no-store'}})
  }
  if(b?.step==='list'){
   const rows=await prisma.$queryRaw`SELECT s.ticket,s.method,s.payment_ref,s.units,s.price,s.submitted_at,
    p.name,o.username outlet,u.username buyer FROM v3_sale_submissions s
    JOIN users o ON o.id=s.outlet_id JOIN users u ON u.id=s.buyer_id JOIN products p ON p.id=s.product_id
    WHERE s.approved IS NULL ORDER BY s.submitted_at LIMIT 50`
   return Response.json(rows,{headers:{'Cache-Control':'no-store'}})
  }
  const approve=b?.step==='approve'
  if((!approve&&b?.step!=='reject')||typeof b.ticket!=='string'||!/^[-a-f0-9]{36}$/.test(b.ticket)
   ||(approve&&(b.verified!==true||!Number.isSafeInteger(b.amount)||typeof b.reference!=='string')))
    return Response.json({error:'Check the payment and handover details.'},{status:400})
  try{
   const n=await prisma.$executeRaw`UPDATE v3_sale_submissions SET approved=${approve},reviewer=${id},retail_checked=${approve&&b.retailChecked===true}
    WHERE ticket=${b.ticket}::uuid AND approved IS NULL AND
    (NOT ${approve} OR (payment_ref=${approve?b.reference:''} AND units*price=${approve?b.amount:0}))`
   if(n===1){
     if(approve)scheduleRewardSms(b.ticket)
     return Response.json({ok:true})
   }
  }catch{
   return Response.json({error:'Cannot settle this sale. Recheck outlet, pricing, stock and funding.'},{status:409})
  }
  return Response.json({error:'Receipt mismatch or already reviewed. Refresh the queue.'},{status:409})
 })
}
