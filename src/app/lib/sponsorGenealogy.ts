import { Prisma } from '@prisma/client'

export const SPONSOR_PAGE_SIZE = 12
export const SPONSOR_SCOPE_DEPTH = 100
export function canReadSponsorView(user: {role:string;is_staff?:boolean;is_admin_delegate?:boolean;permissions?:string[]} | null, admin: boolean): boolean {
  if (!user || user.role !== (admin ? 'admin' : 'reseller')) return false
  if (!admin) return !user.is_staff
  return !(user.is_staff || user.is_admin_delegate) || Boolean(user.permissions?.includes('resellers:view'))
}
export type SponsorMember = {
  user_id: string; member_id: string; username: string; full_name: string
  status: string; created_at: Date | string; package_name: string | null; rank: string | null
  sponsor_username: string | null; placement_parent_username: string | null; direct_referrals: number
}

export function sponsorPage(value: string | null): number {
  const page = Number(value || 1)
  return Number.isSafeInteger(page) && page >= 1 && page <= 10000 ? page : 1
}

// Walk upward from the requested member, never through placement parent_id.
// Bound the walk and reject cycles. Failing to prove membership fails closed.
export function sponsorScopeQuery(actorId: string, rootId: string) {
  return Prisma.sql`
    WITH RECURSIVE ancestors AS (
      SELECT n.user_id,n.sponsor_id,ARRAY[n.user_id] path,0 depth
      FROM binary_tree_nodes n WHERE n.user_id=${rootId}
      UNION ALL
      SELECT n.user_id,n.sponsor_id,a.path || n.user_id,a.depth+1
      FROM ancestors a JOIN binary_tree_nodes n ON n.user_id=a.sponsor_id
      WHERE a.depth<${SPONSOR_SCOPE_DEPTH} AND a.user_id<>${actorId}
        AND NOT n.user_id=ANY(a.path)
    ) SELECT EXISTS(SELECT 1 FROM ancestors WHERE user_id=${actorId}) allowed
  `
}

const memberColumns = Prisma.sql`
  u.id::text user_id,u.member_id,u.username,u.full_name,u.status::text status,u.created_at,
  p.name package_name,rp.rank,s.username sponsor_username,pu.username placement_parent_username,
  (SELECT COUNT(*)::int FROM binary_tree_nodes c JOIN users cu ON cu.id=c.user_id
    WHERE c.sponsor_id=u.id AND cu.role='reseller') direct_referrals
`
const memberJoins = Prisma.sql`
  LEFT JOIN reseller_profiles rp ON rp.user_id=u.id
  LEFT JOIN packages p ON p.id=rp.package_id
  LEFT JOIN users s ON s.id=n.sponsor_id
  LEFT JOIN binary_tree_nodes pn ON pn.id=n.parent_id
  LEFT JOIN users pu ON pu.id=pn.user_id
`
export function sponsorRootQuery(rootId: string) {
  return Prisma.sql`SELECT ${memberColumns} FROM users u
    LEFT JOIN binary_tree_nodes n ON n.user_id=u.id ${memberJoins}
    WHERE u.id=${rootId}`
}
export function sponsorChildrenQuery(rootId: string, page: number, search: string) {
  return Prisma.sql`SELECT ${memberColumns} FROM binary_tree_nodes n
    JOIN users u ON u.id=n.user_id ${memberJoins}
    WHERE n.sponsor_id=${rootId} AND u.role='reseller' AND u.id<>${rootId}
      AND STRPOS(LOWER(CONCAT_WS(' ',u.member_id,u.username,u.full_name)),LOWER(${search}))>0
    ORDER BY u.created_at,u.id LIMIT ${SPONSOR_PAGE_SIZE + 1}
    OFFSET ${(page - 1) * SPONSOR_PAGE_SIZE}`
}
