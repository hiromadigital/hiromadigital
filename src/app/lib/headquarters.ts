import type {Prisma} from '@prisma/client'
type Db=Pick<Prisma.TransactionClient,'$queryRaw'>
export async function headquarters(db:Db){
 const [site]=await db.$queryRaw<{id:string;company:string;username:string;full_name:string}[]>`
   SELECT u.id,h.company,u.username,u.full_name FROM hq_site h
   JOIN users u ON u.id=h.outlet JOIN distributor_profiles d ON d.user_id=u.id
   WHERE u.role='city' AND u.status='active' AND NOT u.login_disabled AND d.is_active AND d.dist_level='branch'`
 return site
}
export async function hqOrder(db:Db,id:string){
 const [row]=await db.$queryRaw<{found:boolean}[]>`SELECT EXISTS(SELECT FROM hq_dispatch WHERE order_id=${id}) found`
 return row.found
}
export const hqLevel='Sogod HQ'
export function allowedNext(current:string,action:string){
 return (action==='prepare'&&current==='pending')||
 (action==='ready'&&current==='processing')||
 (action==='release'&&current==='ready_for_pickup')||
 (action==='cancel'&&['pending','processing','ready_for_pickup'].includes(current))
}

// Financial seller IDs remain unchanged. Admin orders draw from the same physical bins as Sogod.
export async function stockOwner(db:Db,id:string){
 const [row]=await db.$queryRaw<{outlet:string}[]>`
   SELECT h.outlet FROM hq_site h JOIN users u ON u.id=${id} WHERE u.role='admin'`
 return row?.outlet??id
}

export async function ensureHQProduct(db:Pick<Prisma.TransactionClient,'$executeRaw'>, product:{id:string;type:string;is_active:boolean}){
 if(!product.is_active || product.type!=='physical')return
 await db.$executeRaw`INSERT INTO inventory(id,owner_id,product_id,quantity,reserved_quantity,low_stock_threshold,updated_at)
   SELECT gen_random_uuid()::text,h.outlet,${product.id},0,0,10,now() FROM hq_site h
   ON CONFLICT(owner_id,product_id) DO NOTHING`
}
