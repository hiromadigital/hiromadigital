import { NextRequest, NextResponse } from 'next/server'
import { getCurrentUser } from '@/app/lib/auth'
import { isAdminOwner } from '@/app/lib/adminAccessPolicy'
import { withAdminActivity } from '@/app/lib/adminActivity'
import { createRequiredAuditLog, getClientInfo } from '@/app/lib/auditLog'
import { verifyResellerSecurityPin, isSensitiveResellerPinAccepted, getSensitiveResellerPinFailure } from '@/app/lib/resellerSecurityPin'
import { registrationBonusPolicyReady, validateRegistrationBonusPolicy, REGISTRATION_BONUS_LOCK, REGISTRATION_BONUS_MIGRATION } from '@/app/lib/registrationBonusPolicy'
import prisma from '@/app/lib/prisma'

const headers = { 'Cache-Control': 'no-store' }
export async function GET() {
  if (!isAdminOwner(await getCurrentUser())) return NextResponse.json({ error: 'Admin owner access is required.' }, { status: 403, headers })
  if (!await registrationBonusPolicyReady(prisma)) return NextResponse.json({ error: `Apply migration ${REGISTRATION_BONUS_MIGRATION} before using these controls.` }, { status: 503, headers })
  const versions = await prisma.$queryRaw<{ id: string; revision: string; direct_referral_enabled: boolean; package_binary_enabled: boolean; effective_at: Date; created_at: Date; reason: string }[]>`
    SELECT id::text,revision::text,direct_referral_enabled,package_binary_enabled,effective_at,created_at,reason
    FROM public.registration_bonus_policies ORDER BY revision DESC LIMIT 20
  `
  const [active] = await prisma.$queryRaw<{ id: string; direct_referral_enabled: boolean; package_binary_enabled: boolean }[]>`
    SELECT id::text,direct_referral_enabled,package_binary_enabled FROM public.registration_bonus_policies
    WHERE effective_at<=transaction_timestamp() ORDER BY effective_at DESC,revision DESC LIMIT 1
  `
  const [retained] = await prisma.$queryRaw<{ registrations: number; direct_amount: string; binary_amount: string }[]>`
    SELECT count(*) FILTER(WHERE direct_amount>0 OR binary_amount>0)::int AS registrations,
      COALESCE(sum(direct_amount),0)::text AS direct_amount,COALESCE(sum(binary_amount),0)::text AS binary_amount
    FROM public.registration_bonus_retentions
  `
  return NextResponse.json({ latest_id: versions[0]?.id ?? null, versions, retained,
    current: active ?? { id: null, direct_referral_enabled: true, package_binary_enabled: true } }, { headers })
}

export async function PATCH(req: NextRequest) {
  return withAdminActivity(req, async () => {
    const user = await getCurrentUser()
    if (!isAdminOwner(user) || !user) return NextResponse.json({ error: 'Admin owner access is required.' }, { status: 403, headers })
    if (req.headers.get('origin') !== req.nextUrl.origin) return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403, headers })
    if (!await registrationBonusPolicyReady(prisma)) return NextResponse.json({ error: 'The registration bonus migration is required.' }, { status: 503, headers })
    const body = await req.json().catch(() => null)
    let policy
    try { policy = validateRegistrationBonusPolicy(body) }
    catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : 'Invalid policy.' }, { status: 400, headers }) }
    const pin = await verifyResellerSecurityPin(user.id, body.securityPin)
    if (!isSensitiveResellerPinAccepted(pin)) { const failure = getSensitiveResellerPinFailure(pin); return NextResponse.json({ error: failure.error }, { status: failure.status, headers }) }
    try {
      const saved = await prisma.$transaction(async tx => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${REGISTRATION_BONUS_LOCK}))`
        const [latest] = await tx.$queryRaw<{ id: string; effective_at: Date }[]>`SELECT id::text,effective_at FROM public.registration_bonus_policies ORDER BY revision DESC LIMIT 1`
        if ((latest?.id ?? null) !== policy.expected_latest_id) throw new Error('STALE_POLICY')
        if (latest && new Date(policy.effective_at) <= latest.effective_at) throw new Error('EFFECTIVE_TIME_ORDER')
        const [row] = await tx.$queryRaw<{ id: string; effective_at: Date }[]>`
          INSERT INTO public.registration_bonus_policies(direct_referral_enabled,package_binary_enabled,effective_at,created_by,reason)
          VALUES(${policy.direct_referral_enabled},${policy.package_binary_enabled},${policy.effective_at}::timestamptz,${user.id},${policy.reason})
          RETURNING id::text,effective_at
        `
        await createRequiredAuditLog(tx, { user_id: user.id, user_name: user.full_name, user_role: 'admin',
          activity_type: 'registration_bonus_policy_scheduled', category: 'commission', status: 'completed', risk_level: 'high',
          description: 'Scheduled registration-only bonus controls, including existing unused PINs.',
          metadata: { policy_id: row.id, direct_referral_enabled: policy.direct_referral_enabled, package_binary_enabled: policy.package_binary_enabled,
            effective_at: row.effective_at.toISOString(), previous_latest_id: latest?.id ?? null, reason: policy.reason, applies_to_unused_pins: true }, ...getClientInfo(req) })
        return row
      })
      return NextResponse.json({ success: true, ...saved }, { headers })
    } catch (error) {
      if (error instanceof Error && error.message === 'STALE_POLICY') return NextResponse.json({ error: 'Another policy was saved. Reload and review before trying again.' }, { status: 409, headers })
      if (error instanceof Error && error.message === 'EFFECTIVE_TIME_ORDER') return NextResponse.json({ error: 'Choose an effective time after the latest scheduled policy shown in the history.' }, { status: 400, headers })
      console.error('[REGISTRATION BONUS POLICY SAVE FAILED]')
      return NextResponse.json({ error: 'The policy was not confirmed. Reload the policy history before retrying.' }, { status: 409, headers })
    }
  })
}
