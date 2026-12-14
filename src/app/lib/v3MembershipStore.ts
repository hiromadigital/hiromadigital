import type { Prisma } from '@prisma/client'
import { previewQuote, type Member, type Prices } from './v3Membership'

type Reader = Pick<Prisma.TransactionClient,'$queryRaw'>

export async function latestDraft(tx:Reader, id:string) {
  const [row] = await tx.$queryRaw<(Prices & {revision:number})[]>`
    SELECT revision, retail, loyalty, reseller, dealer, city, cost
    FROM public.v3_price_drafts WHERE product_id=${id} ORDER BY revision DESC LIMIT 1`
  return row ?? null
}

// Internal staging preview only. Resolve the buyer from a verified identity.
// Never treat missing membership data as an approved account or a guest.
export async function previewStoredPrice(tx:Reader, productId:string,
  buyer: {kind:'walk_in'} | {kind:'member'|'outlet'; userId:string}) {
  const draft = await latestDraft(tx, productId)
  if (!draft) throw new Error('No V3 draft for this product')
  const {revision,...prices} = draft
  if (buyer.kind === 'walk_in') return {revision,...previewQuote(prices,'walk_in')}
  if (buyer.kind === 'outlet') {
    const [row] = await tx.$queryRaw<{level:string}[]>`
      SELECT d.dist_level::text AS level FROM public.distributor_profiles d
      JOIN public.users u ON u.id=d.user_id
      WHERE d.user_id=${buyer.userId} AND d.is_active AND u.status='active' AND u.role='city'`
    if (row?.level !== 'city' && row?.level !== 'branch') throw new Error('No active V3 outlet')
    return {revision,...previewQuote(prices,row.level)}
  }
  const [member] = await tx.$queryRaw<Member[]>`
    SELECT m.verified_bottles,m.approved_tier,m.approved_by,m.approved_at
    FROM public.v3_memberships m JOIN public.users u ON u.id=m.user_id
    WHERE m.user_id=${buyer.userId} AND u.status='active' AND u.role='reseller'`
  if (!member) throw new Error('No active V3 member record')
  return {revision,...previewQuote(prices,member)}
}
