import {randomUUID} from 'node:crypto'
import {NextRequest, NextResponse} from 'next/server'
import {hashPassword,setAuthCookie,signToken} from '@/app/lib/auth'
import {createRequiredAuditLog,getClientInfo} from '@/app/lib/auditLog'
import {consumeLoginAllowance,allowRegistrationLookup} from '@/app/lib/loginRateLimit'
import {generateMemberId} from '@/app/lib/memberId'
import prisma from '@/app/lib/prisma'
import {joinOrigin,findSponsor} from '@/app/lib/v3Join'
import {parseApplicant,validJoinEmail} from '@/app/lib/v3JoinRules'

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
  if(body?.step!=='register')return fail('Refresh this page to use the new registration form.')
  let applicant
  try {applicant=parseApplicant(body)} catch(e){return fail((e as Error).message)}
  const {first,middle,last,suffix,email,mobile,password,base,birthday}=applicant
  const fullName=[first,middle,last,suffix].filter(Boolean).join(' ')
  const allowance=await consumeLoginAllowance(req.headers,'join:'+email)
  if(!allowance.allowed) return fail('Too many attempts. Please try again later.',429)
  const ref=await findSponsor(sponsor)
  if(!ref) return fail('This sponsor link is no longer available.',404)
  if(await emailTaken(email))return emailConflict()
  try {
    const user=await prisma.$transaction(async tx=>{
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('v3-member-registration'))`
      const [active]=await tx.$queryRaw<{id:string}[]>`SELECT id FROM users WHERE id=${ref.id}
        AND username=${sponsor} AND status='active' AND role='reseller' AND NOT login_disabled FOR UPDATE`
      if(!active || !(await findSponsor(sponsor,tx))) throw new RegistrationError('Sponsor unavailable.')
      const [duplicate]=await tx.$queryRaw<{id:string}[]>`SELECT id FROM users WHERE lower(trim(email))=${email}
        OR right(regexp_replace(mobile,'[^0-9]','','g'),10)=${mobile.slice(1)}
        OR (birthday=${birthday}::date AND person_account_key(full_name,birthday)=person_account_key(${fullName},${birthday}::date)) LIMIT 1`
      if(duplicate) throw new RegistrationError('These contact details are already registered. Sign in or contact support.')
      const taken=new Set((await tx.user.findMany({where:{username:{startsWith:base,mode:'insensitive'}},select:{username:true}}))
        .map(x=>x.username.toLowerCase()))
      let username=base
      for(let n=2;taken.has(username);n++) username=base+n
      const account=await tx.user.create({data:{
        id:'v3_'+randomUUID(),member_id:await generateMemberId(tx),username,role:'reseller',
        full_name:fullName,first_name:first,middle_name:middle||null,
        last_name:last,name_suffix:suffix||null,email:null,mobile,password_hash:await hashPassword(password),
        password_changed_at:new Date(),password_change_required:false,password_is_temporary:false,
      },select:{id:true,username:true,full_name:true}})
      await tx.$executeRaw`UPDATE users SET birthday=${birthday}::date WHERE id=${account.id}`
      await tx.$executeRaw`INSERT INTO v3_memberships(user_id) VALUES (${account.id})`
      await tx.$executeRaw`INSERT INTO v3_referrals(user_id,sponsor_id,verified_email,mobile)
        VALUES (${account.id},${ref.id},NULL,${mobile})`
      await tx.$executeRaw`INSERT INTO v3_member_verification(user_id,pending_email)
        VALUES (${account.id},${email})`
      await createRequiredAuditLog(tx,{user_id:account.id,user_name:account.full_name,user_role:'reseller',
        activity_type:'v3_member_registered',category:'auth',description:'Referral registration. Email and identity verification deferred.',
        metadata:{sponsor_id:ref.id},status:'completed',...getClientInfo(req)})
      return account
    },{timeout:15000})
    await setAuthCookie(await signToken({...user,role:'reseller'}))
    return NextResponse.json({username:user.username})
  }catch(e){
    if(e instanceof RegistrationError)return fail(e.message)
    return fail('Unable to confirm registration. Try signing in or contact support.',409)
  }
}
