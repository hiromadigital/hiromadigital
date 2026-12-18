import type {NextRequest} from 'next/server'
import {getCurrentUser} from '@/app/lib/auth'
import {withAdminActivity} from '@/app/lib/adminActivity'
import {settlementOrigin} from '@/app/lib/v3Stage'
import prisma from '@/app/lib/prisma'
import {resellerMinimum} from '@/app/lib/resellerMinimum'

const reply=(data:object,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}})
export async function POST(req:NextRequest){
 const origin=settlementOrigin(process.env,true)
 if(!origin||req.headers.get('host')!==new URL(origin).host||req.headers.get('origin')!==origin)return new Response(null,{status:403})
 const admin=await getCurrentUser()
 if(admin?.role!=='admin'||admin.actor_id||admin.is_staff||admin.is_admin_delegate)return new Response(null,{status:403})
 const b=await req.json().catch(()=>null)
 if(b?.step==='read')return reply({minimum:await resellerMinimum(prisma)})
 if(b?.step!=='save'||!Number.isInteger(b.minimum)||b.minimum<1||b.minimum>10||!Number.isInteger(b.previous))
   return reply({error:'Enter a whole number from 1 to 10.'},400)
 return withAdminActivity(req,async()=>{
   const count=await prisma.$executeRaw`UPDATE v3_reseller_settings SET minimum=${b.minimum},updated_by=${admin.id},updated_at=now() WHERE minimum=${b.previous}`
   return count===1?reply({minimum:b.minimum}):reply({error:'The minimum changed. Reload the page.'},409)
 })
}
