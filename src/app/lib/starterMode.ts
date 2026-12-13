import type { Prisma } from '@prisma/client'

export async function isSingleBottle(db: Pick<Prisma.TransactionClient,'$queryRaw'>, id: string) {
  // Read older schemas without requiring a coordinated Prisma client upgrade.
  const [row] = await db.$queryRaw<{enabled:boolean}[]>`
    SELECT COALESCE((to_jsonb(p)->>'single_bottle_starter')::boolean,false) AS enabled
    FROM public.packages p WHERE p.id=${id}`
  return row?.enabled === true
}

export async function registrationRewards(db: Pick<Prisma.TransactionClient,'$queryRaw'>,
  pkg: {id:string; direct_referral_bonus:unknown; pairing_bonus_value:unknown}) {
  return await isSingleBottle(db,pkg.id) ? {directAllocation:0,points:0}
    : {directAllocation:pkg.direct_referral_bonus,points:pkg.pairing_bonus_value}
}
