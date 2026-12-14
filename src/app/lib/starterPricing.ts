import type { Prisma } from '@prisma/client'

export class StarterUnavailable extends Error {
  constructor(){super('Starter pricing is unavailable. Ask Admin to save the one-bottle Starter in Packages.')}
}

export async function starterPricing(db: Pick<Prisma.TransactionClient,'$queryRaw'>) {
  const [schema]=await db.$queryRaw<{ready:boolean}[]>`SELECT to_regprocedure('public.starter_prices()') IS NOT NULL AS ready`
  if(!schema.ready) throw new StarterUnavailable()
  const [row] = await db.$queryRaw<{prices:number[]|null}[]>`SELECT public.starter_prices() AS prices`
  if(!row?.prices) throw new StarterUnavailable()
  const [price,reseller_price,city_price,cost_price] = row.prices
  if(!(price>reseller_price && reseller_price>city_price && city_price>cost_price && cost_price>0)) throw new StarterUnavailable()
  return {price,reseller_price,city_price,cost_price}
}
export async function loadPerBottle(db: Pick<Prisma.TransactionClient,'$queryRaw'>) {
  const p = await starterPricing(db)
  return p.price - p.reseller_price
}
