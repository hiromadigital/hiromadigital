import {NextRequest} from 'next/server'
import {getCurrentUser} from '@/app/lib/auth'
import prisma from '@/app/lib/prisma'
import {memberOrigin,settlementOrigin} from '@/app/lib/v3Stage'
import {headquarters} from '@/app/lib/headquarters'
import {notifyActiveAdmins} from '@/app/lib/adminRequestNotifications'
import {consumeWalkInScanProof,hashWalkInScanProof} from '@/app/lib/walkInScanProof'
import {scheduleRewardSms} from '@/app/lib/rewardSms'
import {Prisma} from '@prisma/client'

const reply=(data:object,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}})
const denied=()=>reply({error:'This account cannot perform that action.'},403)
async function access(req:NextRequest){
 const u=await getCurrentUser()
 if(!u||u.is_staff||u.actor_id||u.is_admin_delegate)return
 const admin=u.role==='admin',city=u.role==='city'
 const origin=admin?settlementOrigin(process.env,true):city?settlementOrigin():memberOrigin()
 if(!origin||req.headers.get('host')!==new URL(origin).host||(req.method==='POST'&&req.headers.get('origin')!==origin))return
 const site=await headquarters(prisma)
 if(!site)return
 if(admin||city&&site.id===u.id)return {u,site,mode:admin?'admin':'hq'}
 if(u.role==='reseller'&&u.id.startsWith('v3_'))return {u,site,mode:'member'}
}
type Row={id:string;state:string;buyer:string;receipt:string|null}
export async function GET(req:NextRequest){
 const ctx=await access(req)
 if(!ctx)return denied()
 const {u,mode,site}=ctx
 if(mode!=='member'&&req.nextUrl.searchParams.has('count')){
   const [count]=await prisma.$queryRaw<object[]>`SELECT count(*)::int n FROM starter_requests WHERE outlet=${site.id} AND state IN ('pending','preparing','ready')`
   return reply(count)
 }
 const filter=mode==='member'?Prisma.sql`AND r.buyer=${u.id} ORDER BY r.created_at DESC LIMIT 1`:Prisma.sql`AND r.state IN ('pending','preparing','ready') ORDER BY r.created_at`
 const rows=await prisma.$queryRaw`SELECT r.id,r.state,r.created_at,r.mix,u.username,u.full_name,u.member_id
   FROM starter_requests r JOIN users u ON u.id=r.buyer WHERE r.outlet=${site.id} ${filter}`
 const stock=mode==='hq'?await prisma.$queryRaw`SELECT id,name,available::int FROM v3_checkout_stock WHERE owner_id=${site.id} ORDER BY name`:[]
 return reply({rows,stock,mode})
}

export async function POST(req:NextRequest){
 const ctx=await access(req)
 if(!ctx||!req.headers.get('content-type')?.startsWith('application/json'))return denied()
 const {u,mode,site}=ctx
 const b=await req.json().catch(()=>null)
 const action=b?.action
 if(!(mode==='hq'?['accept','ready','cancel','complete']:mode==='member'?['request','cancel']:[]).includes(action))return denied()
 if(action!=='request'&&(typeof b.id!=='string'||!/^[a-f0-9-]{36}$/.test(b.id)))return denied()
 if(action==='complete'&&(b.handover!==true||b.tester!==true||typeof b.proof!=='string'||!/^[\w-]{43}$/.test(b.proof)||
    !Number.isFinite(b.cash)||b.cash<1990||b.cash>999999999||Number(b.cash.toFixed(2))!==b.cash))return denied()
 if(action==='ready'&&(!b.mix||typeof b.mix!=='object'||Array.isArray(b.mix)||Object.keys(b.mix).length>10))return denied()
 try{
   const result=await prisma.$transaction(async tx=>{
     let hash:string|null=null
     if(action==='complete'){
       const [ready]=await tx.$queryRaw<{buyer:string}[]>`SELECT buyer FROM starter_requests WHERE id=${b.id}::uuid AND state='ready' AND outlet=${site.id}`
       if(!ready)throw Error('Expired')
       await consumeWalkInScanProof(tx,b.proof,u.id,ready.buyer)
       hash=hashWalkInScanProof(b.proof)
     }
     const [r]=await tx.$queryRaw<Row[]>`SELECT id,state,buyer,receipt FROM starter_transition(${u.id},${action},${action==='request'?null:b.id}::uuid,${JSON.stringify(action==='ready'?b.mix:{})}::jsonb,${hash},${action==='complete'?b.cash:null}::numeric)`
     if(action==='request'){
       const title='New reseller upgrade request',message='@'+u.username+' requested 10 perfumes and a free tester for ₱1,990 at Sogod HQ.'
       await notifyActiveAdmins(tx,{title,message,entityType:'starter_request',entityId:r.id,type:'starter_request',actionUrl:'/dashboard/admin/upgrades'})
       await tx.notification.create({data:{user_id:site.id,title,message,type:'starter_request',action_url:'/dashboard/city/upgrades'}})
     }else{
       const message=action==='complete'?'₱1,990 cash received for 10 perfumes and one free tester. Receipt '+r.receipt:
         action==='ready'?'Bring your Digital ID and ₱1,990 cash to Hiroma Sogod HQ.':
         action==='accept'?'Sogod HQ is preparing your 10 perfumes and free tester. Wait for the pickup notice.':'Your upgrade request was cancelled. No payment was recorded.'
       await tx.notification.create({data:{user_id:r.buyer,type:action==='complete'?'starter_paid':'starter_update',
         title:action==='complete'?'Starter package collected':action==='ready'?'Ready for pickup':action==='accept'?'Upgrade accepted':'Upgrade cancelled',message}})
     }
     let ticket:string|undefined
     if(r.receipt){
       const [first]=await tx.$queryRaw<{id:string}[]>`SELECT ticket::text id FROM v3_sale_submissions WHERE payment_ref=${r.receipt+'-1'}`
       ticket=first?.id
     }
     return {state:r.state,receipt:r.receipt,ticket}
   },{timeout:20000})
   if(result.ticket)scheduleRewardSms(result.ticket,true)
   return reply({state:result.state,receipt:result.receipt})
 }catch(e){
   const message=e instanceof Error?e.message:''
   return reply({error:message.includes('Stock unavailable')?'Not enough stock. Refresh and choose ten available bottles.':
     action==='complete'?'Pickup not confirmed. Check Sales & load before retrying. Scan the Digital ID again.':
     'Request unavailable or already updated. Refresh to check the latest status.'},409)
 }
}
