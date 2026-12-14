export const launchPrices = {price:249,reseller_price:199,city_price:179,cost_price:110}

export function pricingIssue(p:typeof launchPrices) {
  if (Object.values(p).some(v=>!Number.isSafeInteger(v)||v<1||v>1000000))
    return 'Enter positive whole peso amounts up to ₱1,000,000.'
  if (p.price<=p.reseller_price || p.reseller_price<=p.city_price)
    return 'SRP must exceed the reseller price, and the reseller price must exceed the City price.'
  if (p.city_price-p.cost_price<30)
    return 'Leave at least ₱30 between City price and cost for the current funding rules.'
  return null
}
