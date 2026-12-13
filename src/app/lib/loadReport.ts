import {loadPerBottle,StarterUnavailable} from './starterPricing'
import {availableLoad} from './cityLoad'
import {NextRequest} from 'next/server'
import {getCurrentUser} from './auth'
import prisma from './prisma'
import {verifyResellerSecurityPin,isSensitiveResellerPinAccepted,getSensitiveResellerPinFailure} from './resellerSecurityPin'

const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store'}})
const fail=(error:string,status=400)=>reply({error},status)
type Scope='admin'|'city'
async function owner(scope:Scope){
  const u=await getCurrentUser()
  if(!u || u.role!==scope || u.is_staff || u.is_admin_delegate || (u.actor_id && u.actor_id!==u.id)) return null
  return prisma.user.findFirst({where:{id:u.id,role:scope,status:'active',login_disabled:false,
    ...(scope==='city'?{distributor_profile:{is:{dist_level:'city',is_active:true}}}:{admin_access_managed:false})},select:{id:true}})
}
export async function loadReport(req:NextRequest,scope:Scope){
  const user=await owner(scope)
  if(!user) return fail('Owner access required.',403)
  const city=scope==='city'?user.id:null
  const rate=await loadPerBottle(prisma).catch(error=>{
    if(error instanceof StarterUnavailable) return null
    throw error
  })
  if(rate===null) return fail(new StarterUnavailable().message,409)
  if(city && req.nextUrl.searchParams.get('view')==='balance'){
    return reply({balance:await availableLoad(prisma,city),rate})
  }
  const page=Number(req.nextUrl.searchParams.get('page')||1)
  if(!Number.isSafeInteger(page)||page<1||page>1000000) return fail('Invalid page.')
  const offset=(page-1)*20
  const tab=req.nextUrl.searchParams.get('tab')==='requests'?'requests':'ledger'
  const data=await prisma.$transaction(async tx=>{
    const [totals]=await tx.$queryRaw<{credits:number;spent:number;balance:number;pending:number}[]>`
      SELECT coalesce(sum(delta) FILTER(WHERE delta>0),0)::float8 credits,
        coalesce(-sum(delta) FILTER(WHERE delta<0),0)::float8 spent,
        (SELECT coalesce(sum(balance),0)::float8 FROM city_load_balances WHERE ${city}::text IS NULL OR city_id=${city}) balance,
        (SELECT count(*)::int FROM city_load_requests WHERE status='pending' AND (${city}::text IS NULL OR city_id=${city})) pending
      FROM city_load_entries WHERE ${city}::text IS NULL OR city_id=${city}`
    const rows=tab==='requests'?await tx.$queryRaw<object[]>`
      SELECT r.id::text,r.created_at,r.status,r.reference,r.amount,u.full_name outlet,u.username,
        a.username actor,r.reviewed_at
      FROM city_load_requests r JOIN users u ON u.id=r.city_id LEFT JOIN users a ON a.id=r.reviewed_by
      WHERE ${city}::text IS NULL OR r.city_id=${city}
      ORDER BY (r.status='pending') DESC,r.created_at DESC,r.id DESC LIMIT 21 OFFSET ${offset}`
    :await tx.$queryRaw<object[]>`
      SELECT e.id::text,e.created_at,u.full_name outlet,u.username,a.username actor,m.username member,
        e.delta amount,e.balance_after::float8 balance,coalesce(r.reference,o.order_number,e.order_id) reference,
        e.order_id,p.bottles,p.progress_after progress,ma.goal,
        (SELECT string_agg(pr.name||' × '||i.quantity,', ' ORDER BY pr.name) FROM order_items i
          JOIN products pr ON pr.id=i.product_id WHERE i.order_id=e.order_id) products
      FROM city_load_entries e JOIN users u ON u.id=e.city_id JOIN users a ON a.id=e.actor_id
        LEFT JOIN users m ON m.id=e.member_id LEFT JOIN orders o ON o.id=e.order_id
        LEFT JOIN city_load_requests r ON r.id=e.request_id LEFT JOIN activation_purchases p ON p.order_id=e.order_id
        LEFT JOIN member_activation ma ON ma.user_id=e.member_id
      WHERE ${city}::text IS NULL OR e.city_id=${city}
      ORDER BY e.id DESC LIMIT 21 OFFSET ${offset}`
    const low=city?[]:await tx.$queryRaw<{username:string}[]>`
      SELECT u.username FROM users u JOIN distributor_profiles d ON d.user_id=u.id
      LEFT JOIN city_load_balances b ON b.city_id=u.id
      WHERE d.dist_level='city' AND d.is_active AND u.status='active' AND u.role='city' AND coalesce(b.balance,0)<${rate}
      ORDER BY u.username LIMIT 21`
    return {rate,totals,low,rows:rows.slice(0,20),more:rows.length>20}
  },{isolationLevel:'RepeatableRead'})
  const methods=city?await prisma.paymentMethod.findMany({
    where:{status:'approved',is_enabled:true,user:{role:'admin',status:'active'},type:{in:['gcash','bank_transfer']}},
    select:{bank_name:true,type:true,account_name:true,account_number:true}}):[]
  return reply({...data,methods})
}
export async function loadAction(req:NextRequest,scope:Scope){
  if(req.headers.get('origin')!==req.nextUrl.origin || !req.headers.get('content-type')?.startsWith('application/json')) return fail('Invalid request origin.',403)
  const user=await owner(scope)
  if(!user) return fail('Owner access required.',403)
  const b=await req.json().catch(()=>null)
  if(typeof b?.id!=='string'||!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(b.id)
    ||!Number.isSafeInteger(b.amount)||b.amount<50||b.amount>1000000||b.amount%50!==0) return fail('Enter a multiple of ₱50 up to ₱1,000,000.')
  const ref=typeof b.reference==='string'?b.reference.trim().toUpperCase().replace(/[ -]/g,''):''
  if(!/^[A-Z0-9]{6,64}$/.test(ref)) return fail('Use the official payment reference, 6–64 letters or digits.')
  if(scope==='city'){
    if(b.action!=='request') return fail('City accounts can only request load.',403)
    const [row]=await prisma.$queryRaw<{result:string}[]>`SELECT request_city_load(${user.id},${b.id}::uuid,${b.amount}::integer,${ref}) result`
    return row.result==='recorded'?reply({message:'Submitted for payment verification.'}):fail('Reference already submitted. Check payment history.',409)
  }
  if(!['approved','rejected'].includes(b.action)) return fail('Invalid decision.')
  const pin=await verifyResellerSecurityPin(user.id,b.securityPin)
  if(!isSensitiveResellerPinAccepted(pin)){
    const f=getSensitiveResellerPinFailure(pin)
    return fail(f.error,f.status)
  }
  const [row]=await prisma.$queryRaw<{result:string}[]>`SELECT review_city_load(${user.id},${b.id}::uuid,${b.action},${b.amount}::integer,${ref}) result`
  return row.result===b.action?reply({message:b.action==='approved'?'Payment verified and load credited.':'Request rejected. No credit issued.'}):
    fail('Request changed, already reviewed or inactive. Refresh and check the payment details.',409)
}
