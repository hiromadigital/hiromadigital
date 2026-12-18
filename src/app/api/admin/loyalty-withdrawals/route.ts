import type {NextRequest} from 'next/server'
import {getCurrentUser} from '@/app/lib/auth'
import {withAdminActivity} from '@/app/lib/adminActivity'
import {settlementOrigin} from '@/app/lib/v3Stage'
import prisma from '@/app/lib/prisma'

const reply=(data:object,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}})
export async function POST(req:NextRequest){
 const origin=settlementOrigin(process.env,true)
 const user=await getCurrentUser()
 if(!origin||req.headers.get('host')!==new URL(origin).host||req.headers.get('origin')!==origin||
   user?.role!=='admin'||user.actor_id||user.is_admin_delegate||user.is_staff)return reply({},403)
 const b=await req.json().catch(()=>null)
 if(b?.step==='list'){
   const rows=await prisma.$queryRaw<object[]>`
     SELECT w.id,u.username,u.full_name,w.amount,w.state,w.requested_at,w.note,
       w.reviewer=${user.id} mine,
       CASE WHEN w.state='processing' AND w.reviewer=${user.id} THEN w.destination END destination
     FROM v3_withdrawals w JOIN users u ON u.id=w.user_id
     ORDER BY w.state IN ('pending','processing') DESC,w.requested_at DESC LIMIT 200`
   return reply({rows})
 }
 if(!['processing','paid','rejected'].includes(b?.step)||typeof b.id!=='string'||typeof b.detail!=='string')return reply({},400)
 return withAdminActivity(req,async()=>{
   try{
     const [r]=await prisma.$queryRaw<{ok:boolean}[]>`SELECT v3_review_withdrawal(${user.id},${b.id}::uuid,${b.step},${b.detail}) ok`
     if(r.ok)return reply({ok:true})
   }catch{}
   return reply({error:'Could not update. Refresh and check the request, account and payment reference before proceeding.'},409)
 })
}
