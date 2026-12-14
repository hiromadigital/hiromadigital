import type { Prisma } from '@prisma/client'

export type Activation = { bottles:number; goal:number; activated_at:Date|null }
export const cityHold = 'For activation purchases, choose a Hiroma Branch or Hiroma Main. For City purchases, show your Digital ID in person.'
export async function memberActivation(db:Pick<Prisma.TransactionClient,'$queryRaw'>,id:string) {
  const [schema]=await db.$queryRaw<{ready:boolean}[]>`SELECT to_regclass('public.member_activation') IS NOT NULL AS ready`
  if (!schema.ready) return null
  const [row]=await db.$queryRaw<Activation[]>`SELECT bottles,goal,activated_at FROM public.member_activation WHERE user_id=${id}`
  return row ?? null
}

export function activationCheckout(m:Activation|null,company:boolean,items:{quantity:number}[]) {
  if (!m || m.activated_at) return null
  if (!company) return cityHold
  const left=m.goal-m.bottles
  if (items.reduce((sum,item)=>sum+Number(item.quantity),0)>left)
    return 'Order up to '+left+' more bottles to activate. Place a separate order at the member price after activation.'
  return null
}
