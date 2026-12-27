import type {NextRequest} from 'next/server'
import {getCurrentUser} from '@/app/lib/auth'
import {withAdminActivity} from '@/app/lib/adminActivity'
import {settlementOrigin} from '@/app/lib/v3Stage'
import prisma from '@/app/lib/prisma'
import {decryptProof} from '@/app/lib/memberProof'

const reply=(data:object,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}})
export async function POST(req:NextRequest){
 const origin=settlementOrigin(process.env,true)
 if(!origin||req.headers.get('host')!==new URL(origin).host||req.headers.get('origin')!==origin)return new Response(null,{status:403})
 const admin=await getCurrentUser()
 if(admin?.role!=='admin'||admin.actor_id||admin.is_staff||admin.is_admin_delegate)return new Response(null,{status:403})
 const b=await req.json().catch(()=>null)
  if(b?.step==='count'){
    const [summary]=await prisma.$queryRaw<{pending:number;latest:string|null}[]>`SELECT count(*)::int AS pending,max(v.submitted_at)::text AS latest
      FROM v3_member_verification v JOIN users u ON u.id=v.user_id
      WHERE v.state='submitted' AND v.submitted_at>now()-interval '7 days'`
    return reply(summary)
  }
 return withAdminActivity(req,async()=>{
  if(b?.step==='list'){
    await prisma.$executeRaw`UPDATE v3_member_verification SET state='retry',proof=NULL,doc_hash=NULL
      WHERE state='submitted' AND submitted_at<=now()-interval '7 days'`
    const page=Number.isSafeInteger(b.page)&&b.page>0&&b.page<=100000?b.page:1
    const [rows,verified,counts]=await prisma.$transaction([
      prisma.$queryRaw`SELECT u.username,u.full_name,v.submitted_at FROM v3_member_verification v
        JOIN users u ON u.id=v.user_id WHERE v.state='submitted' AND v.submitted_at>now()-interval '7 days'
        ORDER BY v.submitted_at,u.id LIMIT 50`,
      prisma.$queryRaw`SELECT u.username,u.full_name,v.submitted_at,v.reviewed_at FROM v3_member_verification v
        JOIN users u ON u.id=v.user_id WHERE v.state='approved'
        ORDER BY v.reviewed_at DESC NULLS LAST,u.id LIMIT 20 OFFSET ${(page-1)*20}`,
      prisma.$queryRaw<{pending:number;approved:number}[]>`SELECT
        count(*) FILTER(WHERE v.state='submitted' AND v.submitted_at>now()-interval '7 days')::int pending,
        count(*) FILTER(WHERE v.state='approved')::int approved
        FROM v3_member_verification v JOIN users u ON u.id=v.user_id`
    ],{isolationLevel:'RepeatableRead'})
    return reply({rows,verified,...counts[0],page})
  }
  if(typeof b?.username!=='string')return reply({error:'Select a member.'},400)
  if(b.step==='profile'){
    const [profile]=await prisma.$queryRaw<object[]>`SELECT u.member_id,u.username,u.full_name,u.created_at,u.status,
      u.email,u.mobile,r.verified_email=lower(trim(u.email)) AS email_verified,s.username AS sponsor,
      m.verified_bottles AS bottles,m.approved_tier AS tier,
      CASE WHEN v.state='submitted' AND v.submitted_at<=now()-interval '7 days' THEN 'retry' ELSE v.state END AS kyc,
      v.submitted_at,v.reviewed_at,v.doc_type
      FROM users u LEFT JOIN v3_memberships m ON m.user_id=u.id
      LEFT JOIN v3_referrals r ON r.user_id=u.id LEFT JOIN users s ON s.id=r.sponsor_id
      LEFT JOIN v3_member_verification v ON v.user_id=u.id
      WHERE u.username=${b.username} AND u.role='reseller' AND left(u.id,3)='v3_'`
    return profile?reply(profile):reply({error:'Member unavailable.'},404)
  }
  if(b.step==='open'){
    const [row]=await prisma.$queryRaw<{user_id:string;proof:Uint8Array;version:string;full_name:string;birthday:string;doc_type:string}[]>`
      SELECT u.full_name,u.birthday::text,v.user_id,v.doc_type,v.proof,v.submitted_at::text AS version
      FROM v3_member_verification v JOIN users u ON u.id=v.user_id WHERE u.username=${b.username} AND v.state='submitted'
      AND v.submitted_at>now()-interval '7 days'`
    if(!row)return reply({error:'Review unavailable.'},409)
    const {user_id,proof,...info}=row
    return reply({...info,...decryptProof(user_id,proof)})
  }
  if(!['approve','retry'].includes(b.step)||typeof b.version!=='string'||(b.step==='approve'&&b.checked!==true))
    return reply({error:'Complete the identity checks.'},400)
  try{
    await prisma.$transaction(async tx=>{
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('v3-member-registration'))`
      const [v]=await tx.$queryRaw<{user_id:string;doc_type:string;doc_hash:string}[]>`
        SELECT v.user_id,v.doc_type,v.doc_hash FROM v3_member_verification v JOIN users u ON u.id=v.user_id
        JOIN v3_referrals r ON r.user_id=u.id WHERE u.username=${b.username} AND v.state='submitted'
        AND v.submitted_at::text=${b.version} AND v.submitted_at>now()-interval '7 days'
        AND lower(u.email)=r.verified_email AND u.status='active' AND NOT u.login_disabled FOR UPDATE OF v,u`
      if(!v)throw Error()
      const approved=b.step==='approve'
      if(approved){
        const n=await tx.$executeRaw`UPDATE users SET identity_document_type=${v.doc_type},identity_document_hash=${v.doc_hash}
          WHERE id=${v.user_id} AND (identity_document_hash IS NULL OR identity_document_hash=${v.doc_hash})
          AND NOT EXISTS(SELECT FROM users WHERE id<>${v.user_id} AND identity_document_hash=${v.doc_hash})`
        if(n!==1)throw Error()
      }
      await tx.$executeRaw`UPDATE v3_member_verification SET state=${approved?'approved':'retry'},proof=NULL,
        reviewer=${admin.id},reviewed_at=now(),doc_hash=CASE WHEN ${approved} THEN doc_hash END WHERE user_id=${v.user_id}`
      await tx.notification.create({data:{user_id:v.user_id,type:'kyc',title:approved?'Identity verified':'New identity photos needed',
        message:approved?'Your ID review is complete. Withdrawal availability is separate.':'Please review your ID details and submit clear photos again.'}})
    })
    return reply({ok:true})
  }catch{return reply({error:'Review could not be completed. Refresh the queue and check for identity conflicts.'},409)}
 })
}
