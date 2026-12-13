import {isSingleBottle} from './starterMode'
import type { Prisma } from '@prisma/client'
import { registrationPackageConfig, validateRegistrationPackage } from './registrationPackageConfiguration'
import { assertRegistrationPinFunding, PackageFundingConfigurationError } from './packageUpgradeConfiguration'

export function retiredPackageInput(body: unknown) {
  if (!body || typeof body!=='object' || Array.isArray(body)) throw new PackageFundingConfigurationError('Enter registration package details.')
  const input=body as Record<string,unknown>
  const allowed=['name','price','registration_customer_price','registration_product_value','products']
  if(Object.keys(input).some(key=>!allowed.includes(key))) throw new PackageFundingConfigurationError('Recruitment bonus fields and upgrade settings are retired and cannot be edited.')
  const price=Number(input.price)
  if(!Number.isFinite(price)||price<=0||Math.abs(price*100-Math.round(price*100))>0.00001) throw new PackageFundingConfigurationError('Enter a positive funding reference with at most two decimal places.')
  if(typeof input.name!=='string'||!input.name.trim()) throw new PackageFundingConfigurationError('The retained package name is required.')
  if(!Array.isArray(input.products)||input.products.length<1||input.products.length>100) throw new PackageFundingConfigurationError('Choose the included products.')
  const seen=new Set<string>()
  const products=input.products.map((row: unknown)=>{
    if(!row||typeof row!=='object') throw new PackageFundingConfigurationError('Invalid package product.')
    const p=row as Record<string,unknown>
    if(typeof p.product_id!=='string'||!p.product_id||seen.has(p.product_id)||typeof p.quantity!=='number'||!Number.isInteger(p.quantity)||p.quantity<1||p.quantity>10000)
      throw new PackageFundingConfigurationError('Each included product requires a unique product and a positive whole quantity.')
    seen.add(p.product_id)
    return {product_id:p.product_id,quantity:p.quantity}
  })
  return {name:input.name.trim(),price,products,registration_customer_price:input.registration_customer_price,registration_product_value:input.registration_product_value}
}

export async function updateRetainedPackage(tx: Prisma.TransactionClient,id: string,input: ReturnType<typeof retiredPackageInput>) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('package-upgrade-funding-configuration'))`
  const prior=await tx.package.findUniqueOrThrow({where:{id}})
  if(await isSingleBottle(tx,id)) throw new PackageFundingConfigurationError('Use the one-bottle Starter editor.')
  if(input.name!==prior.name) throw new PackageFundingConfigurationError('The retained registration package cannot be renamed.')
  if(input.price!==Number(prior.price)) throw new PackageFundingConfigurationError('The legacy funding reference is preserved. Edit the registration customer price and product allocation instead.')
  // Preserve legacy source values for historical contracts; they are no longer
  // editable and the retirement snapshot prevents new recruitment payouts.
  assertRegistrationPinFunding(input.price,prior.direct_referral_bonus,prior.pairing_bonus_value)
  const config=registrationPackageConfig(input.registration_customer_price===undefined?prior.registration_customer_price:input.registration_customer_price,
    input.registration_product_value===undefined?prior.registration_product_value:input.registration_product_value)
  const updated=await tx.package.update({where:{id},data:config})
  await tx.packageProduct.deleteMany({where:{package_id:id}})
  await tx.packageProduct.createMany({data:input.products.map(p=>({...p,package_id:id}))})
  await validateRegistrationPackage(tx,id)
  return {updated,prior,config}
}
