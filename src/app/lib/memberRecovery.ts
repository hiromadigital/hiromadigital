import {createHmac,randomInt} from 'node:crypto'
import {Prisma} from '@prisma/client'
import prisma from './prisma'
import {allowRecoveryMail} from './loginRateLimit'
import {sendPasswordCode,sendUsername} from './v3Email'
import {hashPassword} from './auth'
import {createRequiredAuditLog} from './auditLog'

type Member={id:string;username:string;email:string;password_hash:string}
import type {Lookup} from './recoveryLookup'
export {recoveryLookup} from './recoveryLookup'
const eligible=Prisma.sql`
 FROM users u JOIN v3_referrals r ON r.user_id=u.id
 WHERE left(u.id,3)='v3_' AND u.role='reseller' AND u.status='active' AND NOT u.login_disabled
 AND r.verified_email IS NOT NULL AND lower(trim(u.email))=r.verified_email`

function mac(...parts:string[]){
 const key=process.env.JWT_SECRET
 if(!key||key.length<32)throw Error('Recovery unavailable')
 return createHmac('sha256',key).update(JSON.stringify(['member-recovery-v1',...parts])).digest('hex')
}
const digest=(m:Member,ticket:string,code:string)=>mac('password',m.id,m.email,m.password_hash,ticket,code)

export async function sendRecovery(input:Lookup,ticket:string){
 const match='identifier' in input
   ? input.identifier.includes('@') ? Prisma.sql`r.verified_email=${input.identifier}` : Prisma.sql`lower(u.username)=${input.identifier}`
   : Prisma.sql`lower(trim(u.first_name))=lower(${input.first}) AND lower(trim(u.last_name))=lower(${input.last})
      AND u.birthday::date::text=${input.birthday} AND right(regexp_replace(u.mobile,'[^0-9]','','g'),10)=${input.mobile}`
 const rows=await prisma.$queryRaw<Member[]>`SELECT u.id,u.username,r.verified_email email,u.password_hash ${eligible} AND ${match} LIMIT 2`
 if(rows.length!==1)return
 const m=rows[0]
 if(!await allowRecoveryMail(m.id))return
 if(!('identifier' in input))return sendUsername(m.email,m.username,'reminder',ticket)
 const code=String(randomInt(100000000)).padStart(8,'0')
 const issued=await prisma.$executeRaw`INSERT INTO v3_email_checks(id,sponsor_id,digest,expires_at,email_key)
   VALUES (${ticket},${m.id},${digest(m,ticket,code)},now()+interval '10 minutes',${mac('key',m.id)})
   ON CONFLICT(email_key) DO UPDATE SET id=excluded.id,digest=excluded.digest,expires_at=excluded.expires_at,
     used_at=NULL,failures=0,sent_at=now() WHERE v3_email_checks.sent_at<=now()-interval '60 seconds'`
 if(issued && !await sendPasswordCode(m.email,code,ticket)){
   await prisma.$executeRaw`UPDATE v3_email_checks SET used_at=now() WHERE id=${ticket}`
   console.error('Member recovery delivery failed')
 }
}

export async function resetMemberPassword(ticket:string,code:string,password:string,client:{ip_address:string;device:string}){
 return prisma.$transaction(async tx=>{
   const [m]=await tx.$queryRaw<Member[]>`SELECT u.id,u.username,r.verified_email email,u.password_hash ${eligible}
     AND u.id=(SELECT sponsor_id FROM v3_email_checks WHERE id=${ticket} AND used_at IS NULL
       AND expires_at>now() AND failures<5) FOR UPDATE OF u`
   if(!m)return false
   const d=digest(m,ticket,code)
   const [check]=await tx.$queryRaw<{valid:boolean}[]>`UPDATE v3_email_checks SET
     used_at=CASE WHEN digest=${d} THEN now() ELSE NULL END,
     failures=failures+CASE WHEN digest=${d} THEN 0 ELSE 1 END
     WHERE id=${ticket} AND email_key=${mac('key',m.id)} AND sponsor_id=${m.id}
       AND used_at IS NULL AND failures<5 AND expires_at>clock_timestamp() RETURNING digest=${d} AS valid`
   if(!check?.valid)return false
   const password_hash=await hashPassword(password)
   const now=new Date()
   await tx.user.update({where:{id:m.id},data:{password_hash,password_changed_at:now,password_change_required:false,
     password_is_temporary:false,temporary_password_retained_at:null}})
   await tx.passwordResetToken.updateMany({where:{user_id:m.id,used_at:null},data:{used_at:now}})
   const revoked=await tx.passkeyCredential.deleteMany({where:{user_id:m.id}})
   await createRequiredAuditLog(tx,{user_id:m.id,user_name:m.username,user_role:'reseller',category:'auth',
     activity_type:'member_password_recovered',description:'Password reset via verified email. Existing passkeys revoked.',
     metadata:{revoked_passkey_count:revoked.count},status:'completed',risk_level:'medium',...client})
   return true
 },{timeout:10000})
}
