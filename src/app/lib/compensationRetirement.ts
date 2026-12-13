import type { Prisma } from '@prisma/client'

export const COMPENSATION_RETIREMENT_MIGRATION = '20261213020000_retire_recruitment_compensation'
export type CompensationRetirement = { ready: boolean; active: boolean; version: string | null; effective_at: Date | null; registration_package_id: string | null }

export async function getCompensationRetirement(db: Pick<Prisma.TransactionClient, '$queryRaw'>): Promise<CompensationRetirement> {
  const [schema] = await db.$queryRaw<{ ready: boolean }[]>`SELECT to_regclass('public.compensation_retirements') IS NOT NULL AS ready`
  if (!schema?.ready) return { ready: false, active: false, version: null, effective_at: null, registration_package_id: null }
  const [row] = await db.$queryRaw<{ version: string; effective_at: Date; registration_package_id: string; active: boolean }[]>`
    SELECT version,effective_at,registration_package_id,effective_at<=transaction_timestamp() AS active
    FROM public.compensation_retirements
  `
  return row ? { ready: true, ...row } : { ready: true, active: false, version: null, effective_at: null, registration_package_id: null }
}

export const UPGRADE_RETIRED_MESSAGE = 'Package upgrades are retired. Your existing account, products and earned balances are preserved.'

// Catalog editing is independent of activating the compensation cutover.
// Before migration, allow only the uniquely identified existing Starter.
export async function getEditableRegistrationPackageId(db: Pick<Prisma.TransactionClient, '$queryRaw'>, retirement: CompensationRetirement) {
  if (retirement.registration_package_id) return retirement.registration_package_id
  const rows = await db.$queryRaw<{ id: string }[]>`SELECT id::text FROM public.packages WHERE lower(btrim(name))='starter'`
  return rows.length === 1 ? rows[0].id : null
}
