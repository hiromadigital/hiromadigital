import {after} from 'next/server'
import {sendJoinCode,sendUsername} from '@/app/lib/v3Email'
import {createHmac,randomInt,randomUUID} from 'node:crypto'
import {NextRequest, NextResponse} from 'next/server'
import {hashPassword,setAuthCookie,signToken} from '@/app/lib/auth'
import {createRequiredAuditLog,getClientInfo} from '@/app/lib/auditLog'
import {consumeLoginAllowance,allowRegistrationLookup} from '@/app/lib/loginRateLimit'
import {generateMemberId} from '@/app/lib/memberId'
import prisma from '@/app/lib/prisma'
import {joinOrigin,findSponsor} from '@/app/lib/v3Join'
import {parseApplicant,validJoinEmail} from '@/app/lib/v3JoinRules'
import {hashIdentityDocument} from '@/app/lib/identityDocument'

const fail=(error:string,status=400)=>NextResponse.json({error},{status})
class RegistrationError extends Error {}

async function emailTaken(email:string) {
  const [row]=await prisma.$queryRaw<{taken:boolean}[]>`
    SELECT EXISTS(SELECT FROM users WHERE lower(trim(email))=${email})
      OR EXISTS(SELECT FROM v3_referrals WHERE verified_email=${email}) AS taken`
  return row.taken
}
const emailConflict=()=>NextResponse.json({field:'email',error:'Email is already in use.'},{status:409})

export async function POST(req:NextRequest,{params}:{params:Promise<{sponsor:string}>}) {
  const origin=joinOrigin()
  if(!origin || req.headers.get('host')!==new URL(origin).host || req.headers.get('origin')!==origin || !req.headers.get('content-type')?.startsWith('application/json'))
    return fail('Registration unavailable.',403)
  if(Number(req.headers.get('content-length'))>8192)return fail('Registration details too long.',413)
  const {sponsor}=await params
  const body=await req.json().catch(()=>null)
  if(body?.step==='check-email'){
    const email=typeof body.email==='string'?body.email.trim().toLowerCase():''
    if(!validJoinEmail(email))return fail('Enter a valid email address.')
    if(!await allowRegistrationLookup(req.headers))return fail('Please try again later.',429)
    if(!await findSponsor(sponsor))return fail('This sponsor link is no longer available.',404)
    return await emailTaken(email)?emailConflict():NextResponse.json({ok:true})
  }
  let applicant
  try {applicant=parseApplicant(body)} catch(e){return fail((e as Error).message)}
  const {first,middle,last,suffix,email,mobile,password,base,birthday,birthplace,document}=applicant
  const identity=hashIdentityDocument(applicant.documentType,document)
  const fullName=[first,middle,last,suffix].filter(Boolean).join(' ')
  const allowance=await consumeLoginAllowance(req.headers,'join:'+email)
  if(!allowance.allowed) return fail('Too many attempts. Please try again later.',429)
  const ref=await findSponsor(sponsor)
  if(!ref) return fail('This sponsor link is no longer available.',404)
  const digest=(id:string,code:string)=>createHmac('sha256',process.env.JWT_SECRET!)
    .update(JSON.stringify(['v3-join',id,ref.id,applicant,code])).digest('hex')
  if(body.step==='request') {
    if(await emailTaken(email))return emailConflict()
    const [duplicate]=await prisma.$queryRaw<{id:string}[]>`SELECT id FROM users WHERE
      right(regexp_replace(mobile,'[^0-9]','','g'),10)=${mobile.slice(1)}
      OR identity_document_hash=${identity}
      OR (birthday=${birthday}::date AND person_account_key(full_name,birthday)=person_account_key(${fullName},${birthday}::date)) LIMIT 1`
    if(duplicate)return fail('These details match an existing account. Sign in or contact support.',409)
    const id=randomUUID(), code=String(randomInt(100000,1000000))
    const key=createHmac('sha256',process.env.JWT_SECRET!).update('join-email:'+email).digest('hex')
    await prisma.$executeRaw`DELETE FROM v3_email_checks WHERE expires_at < now()`
    const issued=await prisma.$executeRaw`INSERT INTO v3_email_checks(id,sponsor_id,digest,expires_at,email_key)
      VALUES (${id},${ref.id},${digest(id,code)},now()+interval '10 minutes',${key})
      ON CONFLICT(email_key) DO UPDATE SET id=excluded.id,sponsor_id=excluded.sponsor_id,
        digest=excluded.digest,expires_at=excluded.expires_at,sent_at=now(),used_at=NULL,failures=0
      WHERE v3_email_checks.sent_at<=now()-interval '60 seconds'`
    if(!issued)return fail('Please wait a minute before requesting another code.',429)
    if(!await sendJoinCode(email,code,id)){
      await prisma.$executeRaw`UPDATE v3_email_checks SET used_at=now() WHERE id=${id}`
      return fail('We could not send an email. Please try again in a minute.',503)
    }
    return NextResponse.json({id,localInbox:process.env.V3_EMAIL_TRANSPORT==='mailpit'})
  }
  if(body.step!=='verify'||typeof body.id!=='string'||body.id.length!==36||typeof body.code!=='string'||!/^\d{6}$/.test(body.code))
    return fail('Enter the six-digit code from your email.')
  try {
    const user=await prisma.$transaction(async tx=>{
      const [check]=await tx.$queryRaw<{valid:boolean}[]>`
        UPDATE v3_email_checks SET
          used_at=CASE WHEN digest=${digest(body.id,body.code)} THEN now() ELSE NULL END,
          failures=failures+CASE WHEN digest=${digest(body.id,body.code)} THEN 0 ELSE 1 END
        WHERE id=${body.id} AND sponsor_id=${ref.id} AND failures<5
          AND used_at IS NULL AND expires_at>clock_timestamp()
        RETURNING used_at IS NOT NULL AS valid`
      // Commit failed attempts even when registration cannot continue.
      if(!check?.valid)return null
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('v3-member-registration'))`
      const [active]=await tx.$queryRaw<{id:string}[]>`SELECT id FROM users WHERE id=${ref.id}
        AND username=${sponsor} AND status='active' AND role='reseller' AND NOT login_disabled FOR UPDATE`
      if(!active || !(await findSponsor(sponsor,tx))) throw new RegistrationError('Sponsor unavailable.')
      const [duplicate]=await tx.$queryRaw<{id:string}[]>`SELECT id FROM users WHERE lower(trim(email))=${email}
        OR right(regexp_replace(mobile,'[^0-9]','','g'),10)=${mobile.slice(1)}
        OR identity_document_hash=${identity}
        OR (birthday=${birthday}::date AND person_account_key(full_name,birthday)=person_account_key(${fullName},${birthday}::date)) LIMIT 1`
      if(duplicate) throw new RegistrationError('These contact details are already registered. Sign in or contact support.')
      const taken=new Set((await tx.user.findMany({where:{username:{startsWith:base,mode:'insensitive'}},select:{username:true}}))
        .map(x=>x.username.toLowerCase()))
      let username=base
      for(let n=2;taken.has(username);n++) username=base+n
      const account=await tx.user.create({data:{
        id:'v3_'+randomUUID(),member_id:await generateMemberId(tx),username,role:'reseller',
        full_name:fullName,first_name:first,middle_name:middle||null,
        last_name:last,name_suffix:suffix||null,email,mobile,password_hash:await hashPassword(password),
        password_changed_at:new Date(),password_change_required:false,password_is_temporary:false,
      },select:{id:true,username:true,full_name:true}})
      await tx.$executeRaw`UPDATE users SET birthday=${birthday}::date,birthplace=${birthplace},
        identity_document_type=${applicant.documentType}, identity_document_hash=${identity} WHERE id=${account.id}`
      await tx.$executeRaw`INSERT INTO v3_memberships(user_id) VALUES (${account.id})`
      await tx.$executeRaw`INSERT INTO v3_referrals(user_id,sponsor_id,verified_email,mobile)
        VALUES (${account.id},${ref.id},${email},${mobile})`
      await createRequiredAuditLog(tx,{user_id:account.id,user_name:account.full_name,user_role:'reseller',
        activity_type:'v3_member_registered',category:'auth',description:'Verified referral registration.',
        metadata:{sponsor_id:ref.id},status:'completed',...getClientInfo(req)})
      return account
    },{timeout:15000})
    if(!user)return fail("Incorrect, expired or unavailable code. Check your latest email or request a new code after five failed attempts.")
    await setAuthCookie(await signToken({...user,role:'reseller'}))
    after(async()=>{await sendUsername(email,user.username,'welcome',user.id)})
    return NextResponse.json({username:user.username})
  }catch(e){
    if(e instanceof RegistrationError)return fail(e.message)
    return fail('Unable to confirm registration. Try signing in or contact support.',409)
  }
}
