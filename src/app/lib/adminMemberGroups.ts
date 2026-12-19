import type { Prisma } from '@prisma/client'

// Link registrations use v3_ IDs even after an upgrade. Legacy reseller IDs are unchanged.
export async function adminMemberGroups(db: Pick<Prisma.TransactionClient, '$queryRaw'>) {
  const approved = await db.$queryRaw<{user_id:string;approved_tier:string}[]>`
    SELECT user_id,approved_tier FROM v3_memberships
    WHERE approved_tier IS NOT NULL AND approved_at <= now() AND left(user_id,3)='v3_'`
  const ids = approved.map(row => row.user_id)
  const loyalty: Prisma.UserWhereInput = {
    role: 'reseller', id: { startsWith: 'v3_', notIn: ids },
  }
  const sellers: Prisma.UserWhereInput = {role:'reseller', OR:[{NOT:{id:{startsWith:'v3_'}}},{id:{in:approved.filter(row=>row.approved_tier==='reseller').map(row=>row.user_id)}}]}
  return {loyalty, sellers}
}
