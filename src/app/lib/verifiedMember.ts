import prisma from './prisma'

export async function verifiedMember(email:string) {
  const [member] = await prisma.$queryRaw<{id:string;username:string}[]>`
    SELECT u.id,u.username FROM v3_referrals r JOIN users u ON u.id=r.user_id
    WHERE r.verified_email=${email} AND lower(trim(u.email))=r.verified_email
      AND u.role='reseller' AND u.status='active' AND NOT u.login_disabled
      AND left(u.id,3)='v3_'`
  return member ?? null
}
