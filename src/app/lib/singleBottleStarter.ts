import {pricingIssue} from './catalogRules'
import type { Prisma } from '@prisma/client'
import { PackageFundingConfigurationError as Invalid } from './packageUpgradeConfiguration'
import { validateRegistrationPackage } from './registrationPackageConfiguration'

export function starterTerms(pin: unknown, units: unknown, ids: unknown, srp:number) {
  if (units !== 1) throw new Invalid('Registration requires exactly one bottle.')
  if (typeof pin !== 'number' || !Number.isFinite(pin) || pin <= 0 || !Number.isSafeInteger(srp) || pin >= srp || Math.round(pin * 100) / 100 !== pin)
    throw new Invalid('Enter a positive City PIN price below SRP.')
  if (!Array.isArray(ids) || !ids.length || ids.length > 100 || ids.some(id => typeof id !== 'string' || !id || id.length > 80) || new Set(ids).size !== ids.length)
    throw new Invalid('Select at least one eligible scent without duplicates.')
  return { ids: ids as string[], registration_customer_price: srp, registration_product_value: (srp*100 - Math.round(pin * 100)) / 100 }
}

export async function saveStarter(tx: Prisma.TransactionClient, id: string, terms: ReturnType<typeof starterTerms>) {
  const { ids, ...pricing } = terms
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('package-upgrade-funding-configuration'))`
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'registration-scents:'+id}))`
  const [schema] = await tx.$queryRaw<{ready:boolean}[]>`SELECT to_regprocedure('public.single_bottle_starter_ready()') IS NOT NULL AS ready`
  if (!schema?.ready) throw new Invalid('Apply the single-bottle migration before saving.')
  const prior = await tx.package.findUniqueOrThrow({where:{id}})
  const products = await tx.product.findMany({where:{id:{in:ids},is_active:true,binary_eligible:true},orderBy:{id:'asc'}})
  const reference = products[0]
  if (!reference || products.length !== ids.length || products.some(p =>
    Number(p.price) !== pricing.registration_customer_price || Number(p.reseller_price) !== Number(reference.reseller_price) || Number(p.pu_value) !== 1 ||
    Number(p.city_price) !== Number(reference.city_price) || Number(p.cost_price) !== Number(reference.cost_price) ||
    Number(p.branch_price || 0) !== Number(reference.branch_price || 0)))
    throw new Invalid('Choose active 1 PU scents with identical prices and costs.')
  if (Number(reference.city_price) <= 0 || Number(reference.city_price) > pricing.registration_product_value)
    throw new Invalid('The City PIN price leaves too little to cover the distributor cost.')
  const issue = pricingIssue({price:Number(reference.price),reseller_price:Number(reference.reseller_price),city_price:Number(reference.city_price),cost_price:Number(reference.cost_price)})
  if(issue) throw new Invalid(issue)
  if (pricing.registration_product_value!==Number(reference.reseller_price) || (Number(reference.branch_price)||Number(reference.cost_price))!==Number(reference.cost_price))
    throw new Invalid('Refresh Starter pricing. City PIN equals SRP less reseller price, and Branch uses company cost.')
  if(prior.registration_customer_price!=null && (await tx.$queryRaw<{active:boolean}[]>`SELECT single_bottle_starter AS active FROM packages WHERE id=${id} FOR UPDATE`)[0]?.active) {
    const [current]=await tx.$queryRaw<{prices:number[]}[]>`SELECT public.starter_prices() prices`
    if(current.prices.some((value,i)=>value!==[reference.price,reference.reseller_price,reference.city_price,reference.cost_price].map(Number)[i]))
      throw new Invalid('Change Starter prices in Products before changing the scent selection.')
  }
  await tx.$executeRaw`UPDATE public.packages SET single_bottle_starter=true WHERE id=${id}`
  const updated = await tx.package.update({where:{id},data:pricing})
  await tx.packageProduct.deleteMany({where:{package_id:id}})
  await tx.packageProduct.create({data:{package_id:id,product_id:reference.id,quantity:1}})
  await tx.$executeRaw`DELETE FROM registration_scent_options WHERE package_id=${id}`
  await tx.$executeRaw`INSERT INTO registration_scent_options(package_id,product_id) SELECT ${id},unnest(${ids}::text[])`
  await validateRegistrationPackage(tx,id)
  return {prior,updated}
}
