import {loadPerBottle} from './starterPricing'
import type {Prisma} from '@prisma/client'
import {hashWalkInScanProof} from './walkInScanProof'

export class LoadConflict extends Error {}
export function shortfall(balance:number,required:number) {
  return 'Insufficient distributor load. Required ₱'+required+', available ₱'+balance+'. Add ₱'+(required-balance)+' to the Load Wallet before taking payment.'
}
export async function availableLoad(db:Pick<Prisma.TransactionClient,'$queryRaw'>,city:string) {
  const [r]=await db.$queryRaw<{balance:bigint}[]>`SELECT balance FROM public.city_load_balances WHERE city_id=${city}`
  return Number(r?.balance??0)
}
export async function chargeCityLoad(tx:Prisma.TransactionClient, city:string,actor:string,buyer:string,order:string,proof:string,units:number) {
  const hash=hashWalkInScanProof(proof)
  const [r]=await tx.$queryRaw<{result:string}[]>`SELECT public.spend_city_load(${city},${actor},${buyer},${order},${hash},${units}::integer) AS result`
  if(r?.result==='insufficient') throw new LoadConflict(shortfall(await availableLoad(tx,city),(await loadPerBottle(tx))*units))
  if(r?.result!=='charged') throw new LoadConflict('Verify the member again and check the remaining activation bottles.')
}

// Use recorded charges only. Legacy and Branch orders have no prepaid load cost.
export async function cityLoadCosts(db:Pick<Prisma.TransactionClient,'$queryRaw'>,city:string,ids:string[]) {
  const costs = new Map<string,number>()
  if(!ids.length) return costs
  const [schema] = await db.$queryRaw<{ready:boolean}[]>`SELECT to_regclass('public.city_load_entries') IS NOT NULL AS ready`
  if(!schema.ready) return costs
  const rows = await db.$queryRaw<{order_id:string;unit_cost:number}[]>`
    SELECT e.order_id, -e.delta/a.bottles AS unit_cost
    FROM public.city_load_entries e JOIN public.activation_purchases a ON a.order_id=e.order_id
    WHERE e.city_id=${city} AND e.order_id=ANY(${[...new Set(ids)]}::text[])`
  for(const row of rows) costs.set(row.order_id,row.unit_cost)
  return costs
}
