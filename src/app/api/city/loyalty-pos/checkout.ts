import {scheduleRewardSms} from '@/app/lib/rewardSms'
import prisma from '@/app/lib/prisma'
import {posLookup,posTerms,resellerTerms} from '@/app/lib/v3Pos'
import {consumeWalkInScanProof,hashWalkInScanProof,issueWalkInScanProof} from '@/app/lib/walkInScanProof'

const fail=(error:string)=>Response.json({error},{status:409})
export async function checkout(req:Request,owner:string,origin:string){
 const b=await req.json().catch(()=>null)
 return processSale(b,owner,origin)
}

export function lookupDigitalId(memberId:string,owner:string,origin:string,username?:string,qr=false){
 return processSale({step:'lookup',lookup:memberId},owner,origin,username,qr)
}

async function processSale(b:Record<string,any>|null,owner:string,origin:string,username?:string,qr=false){
 if(!b)return fail('Invalid request.')
 const lookup=b?.step==='lookup'
 const raw=lookup?b.lookup:b?.memberId
 const key=typeof raw==='string'&&posLookup(raw)
 if(!key|| (raw.includes('/')&&![origin,'https://portal.hiromadigital.com','https://hiromadigital.com'].some(host=>raw.startsWith(host+'/verify/member/'))))
   return fail('Scan a Hiroma Digital ID or enter the exact username.')
 const [outlet]=await prisma.$queryRaw<{username:string;channel:string;balance:number|null;minimum:number;reserve:number|null}[]>`
 SELECT minimum,username,channel,balance::float8,company_available::float8 AS reserve FROM v3_checkout_outlets CROSS JOIN v3_reseller_settings WHERE id=${owner}`
 if(!outlet)return fail('This outlet is not enabled for loyalty checkout.')
 const [m]=await prisma.$queryRaw<{id:string;username:string;member_id:string;count:number;tier:string|null}[]>`
 SELECT u.id,u.username,u.member_id,m.verified_bottles AS count,CASE WHEN m.approved_tier='reseller' AND (m.approved_at IS NULL OR m.approved_at>clock_timestamp()) THEN 'invalid' ELSE m.approved_tier END AS tier FROM users u
 JOIN v3_memberships m ON m.user_id=u.id JOIN v3_referrals r ON r.user_id=u.id
 WHERE (u.username=${key.username??null} OR u.member_id=${key.member_id??null})
 AND EXISTS(SELECT FROM users sponsor WHERE sponsor.id=r.sponsor_id AND sponsor.role='reseller' AND sponsor.status='active' AND NOT sponsor.login_disabled)
 AND u.role='reseller' AND u.status='active' AND NOT u.login_disabled`
 if(!m||(username&&m.username.toLowerCase()!==username.toLowerCase()))return fail('No eligible registered or loyalty member found.')
 if(m.tier!==null&&m.tier!=='reseller')return fail('This account is not eligible for outlet checkout. Do not collect payment.')
 const reseller=m.tier==='reseller'
 const terms=reseller?resellerTerms(outlet.minimum,lookup?1:b.quantity):posTerms(m.count)
 const wholesale=reseller&&terms.price===199
 if(lookup){
   const pending=await prisma.$queryRaw<unknown[]>`SELECT 1 FROM v3_sale_submissions WHERE buyer_id=${m.id} AND approved IS NULL`
   if(pending.length)return fail('This member has a receipt awaiting Admin review.')
   const stock=await prisma.$queryRaw`SELECT id,name,available::int FROM v3_checkout_stock WHERE owner_id=${owner} AND available>=1 ORDER BY name`
   const proof=await issueWalkInScanProof(prisma,owner,m.id)
   const [starter]=reseller?[]:await prisma.$queryRaw<{id:string;state:string}[]>`
     SELECT r.id,r.state,coalesce((SELECT json_agg(json_build_object('name',p.name,'units',x.value::int) ORDER BY p.name)
       FROM jsonb_each_text(r.mix) x JOIN products p ON p.id=x.key),'[]'::json) mix
     FROM starter_requests r JOIN hq_site h ON h.outlet=r.outlet
     WHERE r.outlet=${owner} AND r.buyer=${m.id} AND r.state IN ('pending','preparing','ready')`
   if(starter?.state==='ready'&&qr){
     await prisma.$executeRaw`INSERT INTO starter_scans(proof,request_id) VALUES(${hashWalkInScanProof(proof.token)},${starter.id}::uuid)`
   }
   return Response.json({starter:starter?{...starter,scanned:qr}:undefined,settlement:true,username:m.username,member_id:m.member_id,count:m.count,...terms,stock,
    reserve:reseller?outlet.reserve??undefined:undefined,balance:outlet.balance??undefined,outlet:outlet.username,proof:proof.token},{headers:{'Cache-Control':'no-store'}})
 }
 const {product,quantity,price,proof,method,amount}=b
 if(b.outletConfirmed!==true)return fail('Refresh the page and scan again to use outlet checkout.')
 if(wholesale&&b.retailChecked!==true)return fail('Verify the reseller’s retail sales evidence first.')
 if(method==='gcash'&&(typeof b.reference!=='string'||!/^[A-Z0-9_-]{6,100}$/.test(b.reference)))
   return fail('Enter a valid GCash reference.')
 if(!Number.isFinite(amount)||amount<0||amount>9999999999||Number(amount.toFixed(2))!==amount)
   return fail('Check the amount received.')
 if(b.step!=='complete'||!key.member_id||b.paidAndHandedOver!==true||typeof proof!=='string'||!/^[\w-]{43}$/.test(proof)
 ||typeof product!=='string'
 ||!['cash','gcash'].includes(method)||!Number.isSafeInteger(quantity)||quantity<1||quantity>terms.limit
 ||price!==terms.price||(method==='cash'?amount<price*quantity:amount!==price*quantity))return fail(reseller?`Check the receipt and amount for 1 to 10 bottles. ₱199 applies from ${outlet.minimum} bottles.`:'Check receipt, amount and bottle count. Split purchases after bottle five.')
 const hash=hashWalkInScanProof(proof)
 const reference=method==='cash'?'CASH-'+hash.slice(0,20).toUpperCase():b.reference
 try{
   const result=await prisma.$transaction(async tx=>{
     await consumeWalkInScanProof(tx,proof,owner,m.id)
     const [ticket]=await tx.$queryRaw<{receipt:string}[]>`INSERT INTO v3_sale_submissions
     (proof_hash,payment_ref,method,outlet_id,buyer_id,product_id,units,price,channel,tendered)
     VALUES(${hash},${reference},${method},${owner},${m.id},${product},${quantity},${price},${outlet.channel},${amount}) RETURNING ticket::text AS receipt`
     const updated=await tx.$executeRaw`UPDATE v3_sale_submissions SET approved=true,reviewer=${owner},retail_checked=${wholesale}
       WHERE ticket=${ticket.receipt}::uuid AND outlet_id=${owner} AND approved IS NULL`
     if(updated!==1)throw Error('Settlement failed')
     return ticket.receipt
   })
   scheduleRewardSms(result)
   return Response.json({receipt:reference,completed:true})
 }catch(e){
   if(e instanceof Error&&e.message.includes('Insufficient city_load'))return fail('Insufficient City load. Request more load before continuing.')
   return fail('Check the receipt history before retrying. Scan again to refresh stock and pricing.')
 }
}
