import {NextRequest} from 'next/server'
import {randomUUID} from 'node:crypto'
import {getCurrentUser} from '@/app/lib/auth'
import prisma from '@/app/lib/prisma'
import {memberOrigin,settlementOrigin} from '@/app/lib/v3Stage'
import {allowedNext,headquarters} from '@/app/lib/headquarters'
import {buildOrderCancellationEvidence} from '@/app/lib/orderCancellation'
import {reserveOrderStock,releaseOrderStock,finalizeReservedStock,consumeAvailableStock} from '@/app/lib/inventoryReservation'
import {recordInventoryOutEvents} from '@/app/lib/inventoryEvent'
import {getDepositProofUrl,removeDepositProof,uploadDepositProof} from '@/app/lib/depositProof'
import {proposedPrices} from '@/app/lib/v3Membership'
import {perfumes} from '@/app/lib/catalogRules'
import type {Prisma} from '@prisma/client'

type Tx=Prisma.TransactionClient
const json=(data:object,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}})
class Conflict extends Error{}
function check(v:unknown,msg='Order changed or action not permitted. Refresh and try again.'):asserts v{if(!v)throw new Conflict(msg)}
const today=()=>new Date(Date.now()+8*3600000).toISOString().slice(0,10)
async function access(req:NextRequest){
 const u=await getCurrentUser()
 if(!u||u.is_admin_delegate||u.is_staff||u.actor_id)return
 const admin=u.role==='admin'
 const origin=admin?settlementOrigin(process.env,true):u.role==='city'?settlementOrigin():memberOrigin()
 if(!origin||new URL(origin).host!==req.headers.get('host')||(req.method==='POST'&&req.headers.get('origin')!==origin))return
 const site=await headquarters(prisma)
 if(!site)return
 const op=u.role==='city'&&site.id===u.id
 if(admin||op)return {site,u,mode:admin?'admin':'hq'}
 if(u.role==='city'&&await prisma.distributorProfile.findFirst({where:{user_id:u.id,is_active:true,dist_level:'city'}}))return {site,u,mode:'city'}
 if(u.role==='reseller'&&u.id.startsWith('v3_')&&(await prisma.$queryRaw<object[]>`SELECT FROM v3_memberships WHERE user_id=${u.id} AND approved_tier='dealer' AND approved_at<=now()`).length)return {site,u,mode:'dealer'}
}
function dayOf(value:string|null){
 const day=value||today()
 check(/^\d{4}-\d{2}-\d{2}$/.test(day)&&day<=today()&&Number.isFinite(Date.parse(day))&&new Date(day).toISOString().startsWith(day),'Invalid business day.')
 return day
}
async function totals(db:Pick<Tx,'$queryRaw'>,day:string){
 const [row]=await db.$queryRaw<{cash:number;gcash:number;bank:number;other:number;opening:number|null}[]>`
 SELECT coalesce(sum(amount) FILTER(WHERE method IN ('cash','cash_on_pickup')),0)::float8 cash,
 coalesce(sum(amount) FILTER(WHERE method='gcash'),0)::float8 gcash,
 coalesce(sum(amount) FILTER(WHERE method IN ('bank','bank_transfer')),0)::float8 bank,
 coalesce(sum(amount) FILTER(WHERE coalesce(method,'') NOT IN ('cash','cash_on_pickup','gcash','bank','bank_transfer')),0)::float8 other,
 (SELECT (counted-deposit)::float8 FROM hq_close WHERE business_day<${day}::date AND state='verified' ORDER BY business_day DESC LIMIT 1) opening
 FROM hq_collections WHERE (stamp AT TIME ZONE 'Asia/Manila')::date=${day}::date`
 return row
}
export async function GET(req:NextRequest){
 const a=await access(req)
 if(!a)return json({},403)
 const {site,u,mode}=a
 const monitor=mode==='admin'||mode==='hq'
 const day=dayOf(req.nextUrl.searchParams.get('day'))
 const jobs=await prisma.$queryRaw<object[]>`
 SELECT o.id,o.order_number code,h.kind,o.status,o.payment_status payment,o.payment_method method,
 o.payment_reference ref,o.pickup_scheduled_at pickup,o.total_amount::float8 total,o.created_at,o.notes,b.username,b.full_name,
 h.prepared_at,h.ready_at,h.released_at,h.received_at,op.username processor,
 (SELECT json_agg(json_build_object('name',p.name,'qty',i.quantity,'price',i.unit_price)) FROM order_items i JOIN products p ON p.id=i.product_id WHERE i.order_id=o.id) items
 FROM hq_dispatch h JOIN orders o ON o.id=h.order_id JOIN users b ON b.id=o.buyer_id LEFT JOIN users op ON op.id=h.released_by
 WHERE o.seller_id=${site.id} AND (${monitor} OR o.buyer_id=${u.id})
 AND ((o.status<>'cancelled' AND h.received_at IS NULL) OR (o.created_at AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Manila')::date=${day}::date OR NOT ${monitor}) ORDER BY (o.status<>'cancelled' AND h.received_at IS NULL) DESC,o.created_at DESC`
 if(mode==='city')return json({mode,jobs})
 const inventory=await prisma.inventory.findMany({where:{owner_id:site.id,product:{is_active:true,type:'physical'}},select:{product_id:true,quantity:true,reserved_quantity:true,product:{select:{name:true}}},orderBy:{product:{name:'asc'}}})
 if(mode==='dealer')return json({mode,jobs,price:proposedPrices.dealer,products:inventory.filter(i=>perfumes.includes(i.product.name)).map(i=>({id:i.product_id,name:i.product.name,stock:i.quantity-i.reserved_quantity}))})
 const [money,sales,closes,branches,transfers]=await Promise.all([
   totals(prisma,day),
   prisma.$queryRaw<object[]>`SELECT receipt,stamp,method,amount::float8,channel FROM hq_collections WHERE (stamp AT TIME ZONE 'Asia/Manila')::date=${day}::date ORDER BY stamp DESC`,
   prisma.$queryRaw<object[]>`SELECT id,business_day::text AS day,opening::float8,cash::float8,electronic::float8,expenses::float8,counted::float8,deposit::float8,bank_ref,notes,state,review_note,proof IS NOT NULL AS has_proof,submitted_at,reviewed_at,
    (SELECT username FROM users WHERE id=submitted_by) author,(SELECT username FROM users WHERE id=reviewer) reviewer FROM hq_close
    WHERE state='submitted' OR business_day=${day}::date ORDER BY submitted_at DESC`,
   prisma.user.findMany({where:{role:'city',status:'active',id:{not:site.id},distributor_profile:{is:{dist_level:'branch',is_active:true}}},select:{id:true,username:true}}),
   prisma.$queryRaw<object[]>`SELECT t.reference_number code,t.dispatched_at,t.status,u.username FROM inventory_transfers t JOIN users u ON u.id=t.recipient_id WHERE t.dispatched_by_actor_id::text=${site.id} ORDER BY t.dispatched_at DESC LIMIT 30`
 ])
 const locations=mode==='admin'?await prisma.$queryRaw<object[]>`SELECT u.username,d.dist_level,u.role,sum(i.quantity)::int qty,sum(i.reserved_quantity)::int reserved FROM inventory i JOIN users u ON u.id=i.owner_id JOIN products p ON p.id=i.product_id LEFT JOIN distributor_profiles d ON d.user_id=u.id WHERE p.type='physical' AND u.role IN ('city','admin') GROUP BY 1,2,3 ORDER BY 1`:[]
 return json({mode,day,jobs,inventory,locations,money,sales,closes,branches,transfers})
}

function pesos(value:unknown){
 check(typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<1e9&&Number(value.toFixed(2))===value,'Check the cash amounts.')
 return value
}
export async function POST(req:NextRequest){
 const a=await access(req)
 if(!a)return json({},403)
 const {site,u,mode}=a
 const body=await req.json().catch(()=>null)
 if(!body||typeof body.action!=='string')return json({},400)
 const {action,id}=body
 const notes=typeof body.notes==='string'?body.notes.trim().slice(0,600):''
 let proof:string|null=null
 try{
   if(action==='proof'&&(mode==='admin'||mode==='hq')){
     const [r]=await prisma.$queryRaw<{proof:string}[]>`SELECT proof FROM hq_close WHERE id=${id}::uuid`
     check(r?.proof)
     return json({url:await getDepositProofUrl(r.proof)})
   }
   if(action==='close'&&mode==='hq'&&pesos(body.deposit)>0){
     check(typeof body.proof==='string'&&body.proof.length<3800000,'Upload a deposit slip image under 2.7 MB.')
     proof=await uploadDepositProof(site.id,randomUUID(),body.proof)
   }
   await prisma.$transaction(async tx=>{
     if(action==='close'||action==='verify'||action==='reject'){
       check(action==='close'?mode==='hq':mode==='admin')
       await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('hq-close'))`
       if(action==='close'){
         check(typeof body.day==='string'&&body.day.length===10)
         const day=dayOf(body.day)
         await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${site.id}))`
         const m=await totals(tx,day)
         const opening=pesos(body.opening),expenses=pesos(body.expenses),counted=pesos(body.counted),deposit=pesos(body.deposit)
         const ref=deposit?String(body.reference||'').trim().slice(0,100):null
         check(!(await tx.branchCashDeposit.findFirst({where:{branch_id:site.id,status:{not:'rejected'},OR:[{period_start:{lt:new Date(Date.parse(day+'T00:00:00+08:00')+86400000)},period_end:{gt:new Date(day+'T00:00:00+08:00')}},...(ref?[{bank_reference:{equals:ref,mode:'insensitive' as const}}]:[])]}})),'This date already belongs to a branch deposit.')
         check(m.cash===body.cash&&(!deposit||(ref&&ref.length>=4&&proof))&&counted>=deposit,'Check collections, counted cash and deposit details.')
         check(m.opening===null||opening===m.opening,'Opening cash must match the previous verified closing cash.')
         check(!expenses&&Math.abs(opening+m.cash-counted)<0.005||notes.length>=4,'Explain expenses and any cash variance.')
         check(!(await tx.$queryRaw<object[]>`SELECT FROM hq_close WHERE state='submitted' OR (state='verified' AND business_day>=${day}::date)`).length,'Resolve the outstanding close first. Verified days cannot be reopened.')
         await tx.$executeRaw`INSERT INTO hq_close(id,business_day,opening,cash,electronic,expenses,counted,deposit,bank_ref,proof,notes,submitted_by)
           VALUES(${randomUUID()}::uuid,${day}::date,${opening},${m.cash},${m.bank+m.gcash+m.other},${expenses},${counted},${deposit},${ref},${proof},${notes},${u.id})`
         await tx.notification.create({data:{user_id:site.company,type:'hq_close',title:'HQ cash close submitted',message:'Review Sogod collections for '+day,action_url:'/dashboard/admin/headquarters#liquidation'}})
       }else{
         const [row]=await tx.$queryRaw<{day:string;cash:number;electronic:number}[]>`SELECT business_day::text AS day,cash::float8,electronic::float8 FROM hq_close WHERE id=${id}::uuid AND state='submitted' FOR UPDATE`
         check(row)
         const m=await totals(tx,row.day)
         if(action==='verify')check(row.cash===m.cash&&Math.abs(row.electronic-m.gcash-m.bank-m.other)<0.005,'Collections changed. Return this close for recount.')
         else check(notes.length>=4,'Enter a reason for the recount.')
         await tx.notification.create({data:{user_id:site.id,type:'hq_close',title:action==='verify'?'Daily close verified':'Recount requested',message:row.day+' · '+notes,action_url:'/dashboard/city/headquarters#liquidation'}})
         await tx.$executeRaw`UPDATE hq_close SET state=${action==='verify'?'verified':'rejected'},reviewer=${u.id},reviewed_at=now(),review_note=${notes} WHERE id=${id}::uuid`
       }
       return
     }
     if(action==='transfer'||action==='dealer'){
       check(action==='transfer'?mode==='hq':mode==='dealer')
       check(typeof body.product==='string'&&(action==='dealer'||typeof body.branch==='string'))
       check(Number.isSafeInteger(body.qty)&&body.qty>0&&body.qty<=10000)
       const p=await tx.product.findFirstOrThrow({where:{id:body.product,is_active:true,type:'physical'}})
       const item={product_id:p.id,quantity:body.qty}
       check(typeof id==='string'&&/^[a-f0-9-]{36}$/.test(id))
       if(action==='dealer'){
         check(perfumes.includes(p.name)&&(await tx.$queryRaw<object[]>`SELECT FROM v3_memberships WHERE user_id=${u.id} AND approved_tier='dealer' AND approved_at<=now() FOR SHARE`).length)
         const pickup=new Date(String(body.pickup)+'+08:00')
         check(Number.isFinite(+pickup)&&+pickup>=Date.now()+15*60000&&+pickup<Date.now()+30*86400000,'Choose a pickup time 15 minutes to 30 days from now, Philippine time.')
         const price=proposedPrices.dealer
         await reserveOrderStock(tx,site.id,[item])
         const order=await tx.order.create({data:{id,pickup_scheduled_at:pickup,pickup_schedule_timezone:'Asia/Manila',buyer_id:u.id,seller_id:site.id,order_type:'online',status:'pending',payment_method:'cash',payment_status:'unpaid',total_amount:price*body.qty,items:{create:{...item,unit_price:price,unit_acquisition_cost:p.cost_price,subtotal:price*body.qty}}}})
         await tx.$executeRaw`INSERT INTO hq_dispatch(order_id,kind) VALUES(${order.id},'Dealer')`
         await tx.notification.createMany({data:[site.id,site.company].map(user_id=>({user_id,type:'order_pending',title:'Dealer order',message:'New dealer pickup order from @'+u.username,action_url:user_id===site.id?'/dashboard/city/headquarters':'/dashboard/admin/headquarters'}))})
         return
       }
       const dest=await tx.user.findFirstOrThrow({where:{id:body.branch,role:'city',status:'active',distributor_profile:{is:{dist_level:'branch',is_active:true}}}})
       check(dest.id!==site.id)
       await consumeAvailableStock(tx,site.id,[item])
       const remaining=await tx.inventory.findUniqueOrThrow({where:{owner_id_product_id:{owner_id:site.id,product_id:p.id}}})
       const target=await tx.inventory.findUnique({where:{owner_id_product_id:{owner_id:dest.id,product_id:p.id}}})
       const cost=Number(p.cost_price),value=cost*body.qty
       check(cost>0)
       await tx.inventoryTransfer.create({data:{id,reference_number:'HQ-'+id.slice(0,12).toUpperCase(),admin_id:site.company,dispatched_by_actor_id:u.id,recipient_id:dest.id,reference_value:value,notes}})
       await tx.inventoryMovement.createMany({data:[{...item,transfer_id:id,admin_id:site.company,recipient_id:dest.id,unit_cost:cost,unit_price:cost,reference_value:value,sale_value:0,admin_profit:0,is_sale:false,admin_stock_before:remaining.quantity+body.qty,admin_stock_after:remaining.quantity,recipient_stock_before:target?.quantity||0,recipient_stock_after:target?.quantity||0,notes}]})
       await tx.notification.create({data:{user_id:dest.id,type:'inventory_transfer',title:'Incoming HQ transfer',message:body.qty+' × '+p.name+' from Sogod HQ',action_url:'/dashboard/city/inventory'}})
       return
     }
     check(typeof id==='string')
     const [job]=await tx.$queryRaw<{kind:string;released_at:Date|null;received_at:Date|null}[]>`SELECT kind,released_at,received_at FROM hq_dispatch WHERE order_id=${id} FOR UPDATE`
     check(job)
     const o=await tx.order.findFirstOrThrow({where:{id,seller_id:site.id},include:{items:true}})
     const buyer=o.buyer_id===u.id
     if(action==='receive'){
       check(mode==='city'&&buyer&&job.kind==='City'&&job.released_at&&!job.received_at&&o.status==='delivered'&&o.payment_status==='paid')
       for(const i of o.items){
         const key={owner_id:u.id,product_id:i.product_id}
         await tx.inventory.upsert({where:{owner_id_product_id:key},create:{...key,quantity:i.quantity},update:{quantity:{increment:i.quantity}}})
       }
       await tx.$executeRaw`UPDATE hq_dispatch SET received_at=now(),received_by=${u.id} WHERE order_id=${id}`
       return
     }
     check(mode==='hq'||(buyer&&action==='cancel'&&o.status==='pending'))
     check(allowedNext(o.status,action)&&!job.released_at&&o.payment_status==='unpaid')
     const status=action==='prepare'?'processing':action==='ready'?'ready_for_pickup':action==='cancel'?'cancelled':'delivered'
     const cash=o.payment_method==='cash'
     if(action==='cancel')check(notes.length>=4,'Enter a cancellation reason.')
     if(action==='release'){
       check(body.confirmed===true,'Confirm receipt of payment and handover.')
       if(!cash)check(o.payment_reference&&body.reference?.trim()===o.payment_reference&&['gcash','bank_transfer'].includes(o.payment_method||''),'Check the official payment reference.')
     }
     const changed=await tx.order.updateMany({where:{id,status:o.status,payment_status:'unpaid'},data:{status,
       ...(action==='cancel'?buildOrderCancellationEvidence(u,notes):{}),
       ...(action==='release'?{paid_at:new Date(),delivered_at:new Date(),payment_status:'paid',payment_verified_by_actor_id:u.id}:{})}})
     check(changed.count===1)
     if(action==='cancel')await releaseOrderStock(tx,site.id,o.items)
     if(action==='prepare')await tx.$executeRaw`UPDATE hq_dispatch SET prepared_at=now(),prepared_by=${u.id} WHERE order_id=${id}`
     if(action==='ready')await tx.$executeRaw`UPDATE hq_dispatch SET ready_at=now(),ready_by=${u.id} WHERE order_id=${id}`
     if(action==='release'){
       await finalizeReservedStock(tx,site.id,o.items)
       await recordInventoryOutEvents(tx,{ownerId:site.id,actorId:u.id,actorName:u.full_name||u.username,eventType:'hq_wholesale_release',referenceType:'order',referenceId:id,reason:'Sogod HQ wholesale release',items:o.items.map(i=>({product_id:i.product_id,quantity:i.quantity,unit_cost:Number(i.unit_acquisition_cost)})),metadata:{order_number:o.order_number}})
       await tx.$executeRaw`UPDATE hq_dispatch SET released_at=now(),released_by=${u.id},electronic_ref=${cash?null:o.payment_reference?.toUpperCase()},
          received_at=CASE WHEN kind='Dealer' THEN now() END,received_by=CASE WHEN kind='Dealer' THEN ${u.id} END WHERE order_id=${id}`
       if(job.kind==='City')await tx.notification.create({data:{user_id:o.buyer_id,type:'order_delivered',title:'Confirm HQ stock receipt',message:'Confirm the bottles received for '+o.order_number,action_url:'/dashboard/city/headquarters'}})
     }
   })
   return json({ok:true})
 }catch(e){
   if(proof)await removeDepositProof(proof).catch(()=>{})
   return json({error:e instanceof Conflict?e.message:'Could not complete this action. Refresh and check stock, references and order status.'},409)
 }
}
