import { Prisma } from '@prisma/client'
import { getCurrentUser } from '@/app/lib/auth'
import prisma from '@/app/lib/prisma'

export async function GET(request: Request) {
  const user = await getCurrentUser()
  if (user?.role !== 'admin') return Response.json({}, {status:403})
  const params = new URL(request.url).searchParams
  const search = (params.get('search') || '').trim().slice(0,100)
  const page = Math.max(1, Math.min(1000000, Math.trunc(Number(params.get('page'))) || 1))
  const size = 20
  const base = Prisma.sql`FROM users u LEFT JOIN v3_memberships m ON m.user_id=u.id
    LEFT JOIN v3_referrals r ON r.user_id=u.id LEFT JOIN users s ON s.id=r.sponsor_id
    WHERE u.role='reseller' AND left(u.id,3)='v3_'
    AND (m.approved_tier IS NULL OR m.approved_at IS NULL OR m.approved_at>now())`
  const filter = search ? Prisma.sql`AND strpos(lower(concat_ws(' ',u.full_name,u.username,u.member_id,s.username)),lower(${search}))>0` : Prisma.empty
  const [counts,members] = await prisma.$transaction([
    prisma.$queryRaw<{total:number;unlocked:number;matches:number}[]>`
      SELECT count(*)::int total, count(*) FILTER(WHERE m.verified_bottles>=5)::int unlocked,
      count(*) FILTER(WHERE true ${filter})::int matches ${base}`,
    prisma.$queryRaw`SELECT u.member_id,u.full_name,u.username,u.status,u.created_at,
      coalesce(m.verified_bottles,0)::int bottles,s.username sponsor
      ${base} ${filter} ORDER BY u.created_at DESC,u.id LIMIT ${size} OFFSET ${(page-1)*size}`
  ],{isolationLevel:'RepeatableRead'})
  return Response.json({...counts[0],members,size},{headers:{'Cache-Control':'private, no-store'}})
}
