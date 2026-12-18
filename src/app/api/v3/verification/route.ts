import {createHmac,randomInt,randomUUID} from 'node:crypto'
import sharp from 'sharp'
import prisma from '@/app/lib/prisma'
import {getCurrentUser} from '@/app/lib/auth'
import {memberOrigin} from '@/app/lib/v3Stage'
import {consumeLoginAllowance} from '@/app/lib/loginRateLimit'
import {validJoinEmail} from '@/app/lib/v3JoinRules'
import {sendJoinCode} from '@/app/lib/v3Email'
import {hashIdentityDocument} from '@/app/lib/identityDocument'
import {encryptProof} from '@/app/lib/memberProof'

const json=(data:object,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}})
const fail=(error:string,status=400)=>json({error},status)
async function current(req:Request){
 const origin=memberOrigin()
 if(!origin||req.headers.get('host')!==new URL(origin).host||(req.method==='POST'&&req.headers.get('origin')!==origin))return
 const u=await getCurrentUser()
 if(u?.id.startsWith('v3_')&&u.role==='reseller'&&!u.is_staff&&!u.actor_id&&!u.is_admin_delegate)return u.id
}
export async function GET(req:Request){
 const id=await current(req)
 if(!id)return fail('Sign in again.',403)
 await prisma.$executeRaw`UPDATE v3_member_verification SET state='retry',proof=NULL,doc_hash=NULL
   WHERE user_id=${id} AND state='submitted' AND submitted_at<=now()-interval '7 days'`
 const [row]=await prisma.$queryRaw<object[]>`
 SELECT u.full_name,u.birthday::text,coalesce(r.verified_email,v.pending_email,'') email,
   coalesce(r.verified_email=lower(u.email),false) verified,v.state,u.identity_document_type locked_type
 FROM users u JOIN v3_referrals r ON r.user_id=u.id JOIN v3_member_verification v ON v.user_id=u.id
 WHERE v.user_id=${id}`
 return row?json(row):fail('Verification unavailable.',409)
}
async function photo(file:FormDataEntryValue|null){
 if(!(file instanceof File)||file.size>1200000)throw Error()
 const src=sharp(Buffer.from(await file.arrayBuffer()),{limitInputPixels:5000000})
 const meta=await src.metadata()
 if(meta.format!=='jpeg'||Math.min(meta.width,meta.height)<240)throw Error()
 const out=await src.rotate().resize(1500,1500,{fit:'inside',withoutEnlargement:true}).jpeg({quality:85}).toBuffer()
 return out.toString('base64')
}
export async function POST(req:Request){
 const id=await current(req)
 if(!id)return fail('Sign in again.',403)
 if(Number(req.headers.get('content-length'))>2800000)return fail('Please use smaller photos.')
 if(!(await consumeLoginAllowance(req.headers,'verification:'+id)).allowed)return fail('Please try again later.',429)
 if(req.headers.get('content-type')?.startsWith('multipart/form-data')){
   const form=await req.formData().catch(()=>null)
   if(!form||form.get('consent')!=='yes')return fail('Consent is required.')
   const type=String(form.get('type')||''),number=String(form.get('number')||'').trim()
   if(!number||number.length>64||/^TEST-/i.test(number))return fail('Check the ID number.')
   let hash,proof
   try{
     hash=hashIdentityDocument(type,number)
     const front=await photo(form.get('id')),selfie=await photo(form.get('selfie'))
     if(front===selfie)return fail('Use a separate selfie holding your ID.')
     proof=encryptProof(id,{number,id:front,selfie})
     if(proof.length>3000000)throw Error()
   }catch{return fail('Check the ID number and upload two clear photos.')}
   try{
     const n=await prisma.$executeRaw`UPDATE v3_member_verification v SET state='submitted',doc_type=${type},doc_hash=${hash},
       proof=${proof},submitted_at=now(),reviewed_at=NULL,reviewer=NULL
       FROM users u JOIN v3_referrals r ON r.user_id=u.id WHERE u.id=${id} AND v.user_id=u.id AND v.state IN ('incomplete','retry')
       AND lower(u.email)=r.verified_email AND (u.identity_document_hash IS NULL OR u.identity_document_hash=${hash})
       AND NOT EXISTS(SELECT FROM users other WHERE other.id<>u.id AND other.identity_document_hash=${hash})`
     if(n===1)return json({ok:true})
   }catch{ /* No document details in errors. */ }
   return fail('Check your registered ID, verification status and email. Contact support if you need help.',409)
 }
 const body=await req.json().catch(()=>null)
 const email=typeof body?.email==='string'?body.email.trim().toLowerCase():''
 if(!validJoinEmail(email))return fail('Enter a valid email.')
 const mac=(input:string)=>createHmac('sha256',process.env.JWT_SECRET!).update(input).digest('hex')
 const digest=(ticket:string,code:string)=>mac(JSON.stringify(['member-email',id,email,ticket,code]))
 if(body.step==='request'){
   if(!(await consumeLoginAllowance(req.headers,'verify-destination:'+email)).allowed)return fail('Please try again later.',429)
   await prisma.$executeRaw`DELETE FROM v3_email_checks WHERE expires_at<now()`
   const ticket=randomUUID(),code=String(randomInt(100000,1000000))
   const issued=await prisma.$executeRaw`INSERT INTO v3_email_checks(id,sponsor_id,digest,expires_at,email_key)
     SELECT ${ticket},${id},${digest(ticket,code)},now()+interval '10 minutes',${mac('member:'+id)}
     FROM v3_referrals WHERE user_id=${id} AND verified_email IS NULL
     AND NOT EXISTS(SELECT FROM users WHERE lower(trim(email))=${email})
     ON CONFLICT(email_key) DO UPDATE SET id=excluded.id,digest=excluded.digest,expires_at=excluded.expires_at,sent_at=now(),used_at=NULL,failures=0
     WHERE v3_email_checks.sent_at<=now()-interval '60 seconds'`
   if(!issued)return fail('Wait a minute or use an email that is not registered.')
   if(!await sendJoinCode(email,code,ticket)){
     await prisma.$executeRaw`UPDATE v3_email_checks SET used_at=now() WHERE id=${ticket}`
     return fail('Unable to send the code. Try again later.',503)
   }
   return json({ticket})
 }
 if(body.step!=='verify'||typeof body.ticket!=='string'||body.ticket.length!==36||typeof body.code!=='string'||!/^\d{6}$/.test(body.code))return fail('Enter the six-digit code.')
 try{
   const ok=await prisma.$transaction(async tx=>{
     const d=digest(body.ticket,body.code)
     const [check]=await tx.$queryRaw<{valid:boolean}[]>`UPDATE v3_email_checks SET used_at=CASE WHEN digest=${d} THEN now() ELSE NULL END,
       failures=failures+CASE WHEN digest=${d} THEN 0 ELSE 1 END
       WHERE id=${body.ticket} AND sponsor_id=${id} AND failures<5 AND used_at IS NULL AND expires_at>clock_timestamp()
       RETURNING used_at IS NOT NULL AS valid`
     if(!check?.valid)return false
     await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('v3-member-registration'))`
     if(await tx.$executeRaw`UPDATE users SET email=${email} WHERE id=${id} AND email IS NULL AND NOT EXISTS(SELECT FROM users WHERE lower(trim(email))=${email})`!==1)throw Error()
     if(await tx.$executeRaw`UPDATE v3_referrals SET verified_email=${email} WHERE user_id=${id} AND verified_email IS NULL`!==1)throw Error()
     await tx.$executeRaw`UPDATE v3_member_verification SET pending_email=NULL WHERE user_id=${id}`
     return true
   })
   return ok?json({ok:true}):fail('Invalid or expired code. Request another after five attempts.')
 }catch{return fail('Cannot confirm this email. Check the address or contact support.',409)}
}
