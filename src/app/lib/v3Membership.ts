// Proposed defaults for the editor only. Quotes always require a saved price revision.
export const proposedPrices = { retail: 249, loyalty: 219, reseller: 199, dealer: 189, city: 179, cost: 110 }
export type Prices = typeof proposedPrices
export type PriceKey = keyof Prices
export const labels: Record<PriceKey, string> = {
  retail: 'Walk-in & registered', loyalty: 'Loyalty member', reseller: 'Business reseller',
  dealer: 'Authorized dealer', city: 'City distributor', cost: 'HQ & branch cost',
}
export const keys = Object.keys(labels) as PriceKey[]

export function validPrices(value: unknown): value is Prices {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== keys.length) return false
  const p = value as Prices
  return keys.every((k,i) => Object.hasOwn(p,k) && Number.isSafeInteger(p[k]) && p[k] > 0 &&
    p[k] <= 1000000 && (!i || p[k] < p[keys[i-1]]))
}

export type Member = {
  verified_bottles: number
  approved_tier: 'reseller' | 'dealer' | null
  approved_by: string | null
  approved_at: Date | null
}

// Only pass trusted membership records. A missing row is never a business approval.
export function classifyMember(member: Member) {
  const {verified_bottles: count, approved_tier: tier, approved_by, approved_at} = member
  if (!Number.isSafeInteger(count) || count < 0) throw new Error('Invalid verified bottle count')
  if (tier !== null) {
    if ((tier === 'dealer' && count < 5) || !approved_by || !approved_at || !Number.isFinite(approved_at.getTime()) ||
        (tier !== 'reseller' && tier !== 'dealer')) throw new Error('Invalid business approval')
    return tier
  }
  if (approved_by !== null || approved_at !== null) throw new Error('Incomplete business approval')
  return count >= 5 ? 'loyalty' : 'registered'
}

// Internal stock movements are separate from customer purchases.
export function previewQuote(p: Prices, buyer: Member | 'walk_in' | 'city' | 'branch') {
  if (!validPrices(p)) throw new Error('Missing or invalid price revision')
  if (buyer === 'branch') return { classification: buyer, unitCost: p.cost, sale: false, unitPrice: 0 }
  const classification = typeof buyer === 'object' ? classifyMember(buyer) : buyer
  const key = classification === 'walk_in' || classification === 'registered' ? 'retail' : classification
  return { classification, sale: true, unitPrice: p[key] }
}
