import {proposedPrices as v3} from './v3Membership'

export const perfumes=['APHRODITE','APOLLO','ATHENA','CALLIOPE','CIRCE','CLIO','CRONUS','HADES','HERMES','KRATOS','POSEDION','TYPHON','VESTA','VICTORIA','ZEPHYRUS']
export const launchPrices = {price:v3.retail,reseller_price:v3.reseller,city_price:v3.city,cost_price:v3.cost}
export const perfumeTarget = {...launchPrices,branch_price:v3.cost}
export function isV3Perfume(p:{type:string;name:string}){
  return p.type==='physical' && perfumes.includes(p.name)
}
export function matchesPerfumePrices(p:typeof perfumeTarget){
  return (Object.keys(perfumeTarget) as (keyof typeof perfumeTarget)[]).every(key=>Number(p[key])===perfumeTarget[key])
}

export function pricingIssue(p:typeof launchPrices) {
  if (Object.values(p).some(v=>!Number.isSafeInteger(v)||v<1||v>1000000))
    return 'Enter positive whole peso amounts up to ₱1,000,000.'
  if (p.price<=p.reseller_price || p.reseller_price<=p.city_price)
    return 'SRP must exceed the reseller price, and the reseller price must exceed the City price.'
  if (p.city_price-p.cost_price<30)
    return 'Leave at least ₱30 between City price and cost for the current funding rules.'
  return null
}
