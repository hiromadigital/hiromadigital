import type { Prisma } from '@prisma/client'

export const REGISTRATION_BONUS_LOCK = 'registration-bonus-policy'
export const REGISTRATION_BONUS_MIGRATION = '20261213010000_registration_bonus_policy'
export type RegistrationBonusDecision = { direct_referral_enabled: boolean; package_binary_enabled: boolean; bonus_policy_id: string | null; compensation_retirement_version: string | null }

export function validateRegistrationBonusPolicy(body: unknown, now = Date.now()) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('Enter a registration bonus policy.')
  const input = body as Record<string, unknown>
  if (typeof input.direct_referral_enabled !== 'boolean' || typeof input.package_binary_enabled !== 'boolean')
    throw new Error('Both bonus controls must be ON or OFF.')
  if (input.apply_to_unused_pins !== true) throw new Error('Confirm that this policy applies to future registrations using existing unused PINs.')
  const reason = typeof input.reason === 'string' ? input.reason.trim() : ''
  if (reason.length < 10 || reason.length > 500) throw new Error('Enter a reason from 10 to 500 characters.')
  const at = typeof input.effective_at === 'string' ? Date.parse(input.effective_at) : NaN
  if (!Number.isFinite(at) || at < now + 60_000 || at > now + 90 * 86_400_000)
    throw new Error('Choose an effective time from one minute to 90 days in the future.')
  const expected = input.expected_latest_id
  if (expected !== null && (typeof expected !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(expected)))
    throw new Error('Reload the current policy before saving.')
  return { direct_referral_enabled: input.direct_referral_enabled, package_binary_enabled: input.package_binary_enabled,
    effective_at: new Date(at).toISOString(), reason, expected_latest_id: expected as string | null }
}

export async function registrationBonusPolicyReady(db: Pick<Prisma.TransactionClient, '$queryRaw'>) {
  const [row] = await db.$queryRaw<{ ready: boolean }[]>`
    SELECT to_regclass('public.registration_bonus_policies') IS NOT NULL AS ready
  `
  return row?.ready === true
}

export async function readRegistrationBonusDecision(tx: Prisma.TransactionClient, financialId: string): Promise<RegistrationBonusDecision> {
  // Compatibility while the additive migration is staged. No OFF setting is
  // available until the database can author and enforce its source snapshot.
  if (!await registrationBonusPolicyReady(tx)) return { direct_referral_enabled: true, package_binary_enabled: true, bonus_policy_id: null, compensation_retirement_version: null }
  const [row] = await tx.$queryRaw<RegistrationBonusDecision[]>`
    SELECT direct_referral_enabled,package_binary_enabled,bonus_policy_id::text,
      to_jsonb(registration_financials)->>'compensation_retirement_version' AS compensation_retirement_version
    FROM public.registration_financials WHERE id=${financialId}::uuid
  `
  if (!row) throw new Error('The registration bonus decision could not be confirmed.')
  return row
}
