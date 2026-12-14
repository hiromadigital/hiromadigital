import type { Prisma } from '@prisma/client'
import { resolveRegistrationFulfillment } from './registrationFulfillment'
import { RegistrationPinSnapshotError, type RegistrationPinSnapshot } from './registrationPinSnapshot'

type Reader=Pick<Prisma.TransactionClient,'$queryRaw'|'product'|'inventory'|'posRegistrationIntake'>
export type ScentProduct={id:string;name:string;type:string;price:unknown;reseller_price:unknown;city_price:unknown;branch_price:unknown;cost_price:unknown}
export function equivalentScent(issued:RegistrationPinSnapshot,p:ScentProduct){
  if(issued.units!==1||issued.products.length!==1)return false
  const original=issued.products[0], cents=(v:unknown)=>Math.round(Number(v)*100)
  const cost=issued.acquisitionTier==='city'?Number(p.city_price)||Number(p.cost_price):issued.acquisitionTier==='branch'?Number(p.branch_price)||Number(p.cost_price):Number(p.cost_price)
  return cents(p.price)===cents(original.srp_snapshot)&&cents(Number(p.reseller_price)||p.price)===cents(original.reseller_price_snapshot)&&cents(cost)===cents(original.unit_acquisition_cost_snapshot)
}
export async function readScentChoices(db:Reader,pinId:string,ownerId:string,issued:RegistrationPinSnapshot){
  const [schema]=await db.$queryRaw<{ready:boolean}[]>`SELECT to_regclass('public.registration_scent_options') IS NOT NULL AS ready`
  if(!schema?.ready||issued.units!==1||issued.products.length!==1)return {enabled:false,choices:[]}
  if(await db.posRegistrationIntake.findFirst({where:{pin_id:pinId},select:{id:true}}))return {enabled:false,choices:[]}
  const allowed=await db.$queryRaw<{product_id:string}[]>`SELECT product_id FROM registration_scent_options WHERE package_id=${issued.packageId}`
  if(!allowed.length)return {enabled:false,choices:[]}
  const ids=allowed.map(p=>p.product_id)
  const [products,stock]=await Promise.all([
    db.product.findMany({where:{id:{in:ids},is_active:true,binary_eligible:true},select:{id:true,name:true,type:true,price:true,reseller_price:true,city_price:true,branch_price:true,cost_price:true},orderBy:{name:'asc'}}),
    db.inventory.findMany({where:{owner_id:ownerId,product_id:{in:ids}},select:{product_id:true,quantity:true,reserved_quantity:true}}),
  ])
  const quantities=new Map(stock.map(s=>[s.product_id,Math.max(0,s.quantity-s.reserved_quantity)]))
  return {enabled:true,choices:products.filter(p=>equivalentScent(issued,p)&&(quantities.get(p.id)||0)>0).map(product=>({product,available:quantities.get(product.id)!}))}
}
export async function selectedScentFulfillment(db:Reader,pinId:string,ownerId:string,issued:RegistrationPinSnapshot,selection:unknown){
  const catalog=await readScentChoices(db,pinId,ownerId,issued)
  if(!catalog.enabled){if(selection!=null&&selection!=='')throw new RegistrationPinSnapshotError('This PIN keeps its original package contents. A scent choice cannot replace this paid bundle.');return null}
  const chosen=catalog.choices.find(c=>c.product.id===selection)
  if(!chosen)throw new RegistrationPinSnapshotError('Choose one available registration perfume. If stock changed, refresh the perfume choices; your form and PIN are preserved.')
  const products=[{product_id:chosen.product.id,quantity:1,product:chosen.product}]
  return {snapshot:resolveRegistrationFulfillment(issued,products),products}
}

export async function hasRegistrationScentOptions(db:Pick<Prisma.TransactionClient,'$queryRaw'>,packageId:string){
 const [schema]=await db.$queryRaw<{ready:boolean}[]>`SELECT to_regclass('public.registration_scent_options') IS NOT NULL AS ready`
 if(!schema?.ready)return false
 const [row]=await db.$queryRaw<{enabled:boolean}[]>`SELECT EXISTS(SELECT 1 FROM registration_scent_options WHERE package_id=${packageId}) AS enabled`
 return row.enabled
}
