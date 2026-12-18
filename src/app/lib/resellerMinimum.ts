import type {Prisma} from '@prisma/client'

export async function resellerMinimum(db:Pick<Prisma.TransactionClient,'$queryRaw'>){
 const [setting]=await db.$queryRaw<{minimum:number}[]>`SELECT minimum FROM v3_reseller_settings FOR SHARE`
 if(!setting)throw Error('Reseller settings unavailable')
 return setting.minimum
}

export function bottleCount(items:{product_id:string;quantity:number}[],products:{id:string;type:string}[]){
 const physical=new Set(products.filter(p=>p.type==='physical').map(p=>p.id))
 return items.reduce((sum,i)=>sum+(physical.has(i.product_id)?i.quantity:0),0)
}
