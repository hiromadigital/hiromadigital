import {notifyActiveAdmins} from '@/app/lib/adminRequestNotifications'
import {getCurrentUser} from '@/app/lib/auth'
import prisma from '@/app/lib/prisma'
import {getResellerPayoutMode} from '@/app/lib/resellerPayoutPolicy'
import {verifyResellerSecurityPin,isSensitiveResellerPinAccepted,getSensitiveResellerPinFailure} from '@/app/lib/resellerSecurityPin'

const reply=(data:object,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}})
async function member(){
 const u=await getCurrentUser()
 return u?.id.startsWith('v3_')&&u.role==='reseller'&&!u.is_staff&&!u.actor_id&&!u.is_admin_delegate?u.id:null
}
export async function GET(req:Request){
 const uid=await member()
 if(!uid)return reply({},403)
 const [info]=await prisma.$queryRaw<{eligible:boolean;verified:boolean;pin:boolean;available:number}[]>`
   SELECT m.approved_tier IS NULL eligible,v3_withdrawal_verified(m.user_id) verified,
     u.two_factor_enabled pin,b.available::float8 available
   FROM v3_memberships m JOIN users u ON u.id=m.user_id JOIN v3_member_balances b ON b.user_id=m.user_id
   WHERE m.user_id=${uid}`
 if(!info)return reply({},403)
 const page=Number(new URL(req.url).searchParams.get('page')??1)
 if(!Number.isSafeInteger(page)||page<1||page>100000)return reply({},400)
 const history=await prisma.$queryRaw<object[]>`
   SELECT id,amount,state,requested_at,claimed_at,resolved_at,note FROM v3_withdrawals WHERE user_id=${uid} ORDER BY requested_at DESC,id DESC LIMIT 31 OFFSET ${(page-1)*30}`
 const accounts=info.eligible&&info.verified?await prisma.paymentMethod.findMany({
   where:{user_id:uid,status:'approved',is_enabled:true},select:{id:true,type:true,bank_name:true,account_number:true}
 }):[]
 return reply({...info,history:history.slice(0,30),hasMore:history.length>30,accountMode:await getResellerPayoutMode()==='account',
   methods:accounts.map(a=>({id:a.id,label:(a.bank_name||a.type)+' •••• '+a.account_number.slice(-4)}))})
}
export async function POST(req:Request){
 const uid=await member()
 if(!uid)return reply({},403)
 const b=await req.json().catch(()=>null)
 if(!Number.isSafeInteger(b?.amount)||b.amount<100||b.amount>2147483647||typeof b.method!=='string'||
    typeof b.id!=='string'||!/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(b.id))
   return reply({error:'Enter at least PHP 100 in whole pesos and select a payout account.'},400)
 if(await getResellerPayoutMode()!=='account')return reply({error:'Account payouts are temporarily unavailable.'},409)
 const pin=await verifyResellerSecurityPin(uid,b.pin)
 if(!isSensitiveResellerPinAccepted(pin)){
   const failure=getSensitiveResellerPinFailure(pin)
   return reply({error:failure.error},failure.status)
 }
 const row=await prisma.$transaction(async tx=>{
   const [created]=await tx.$queryRaw<{result:string}[]>`SELECT v3_request_withdrawal(${uid},${b.id}::uuid,${b.amount}::int,${b.method}) result`
   if(created.result==='ok')await notifyActiveAdmins(tx,{
     type:'loyalty_withdrawal',title:'Loyalty withdrawal requested',message:'Review a new loyalty withdrawal in Payouts.',
     amount:b.amount,entityType:'loyalty_withdrawal',entityId:b.id,actionUrl:'/dashboard/admin/payouts'
   })
   return created
 })
 if(row?.result==='ok'||row?.result==='replay')return reply({ok:true})
 const errors:Record<string,string>={balance:'Check your available balance.',open:'You already have an open request.',method:'Select an approved payout account.',verify:'Verify your email and identity first.'}
 return reply({error:errors[row?.result]||'This account is not eligible.'},409)
}
