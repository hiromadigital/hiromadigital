import { NextRequest, NextResponse } from 'next/server'
import { getCurrentUser, verifyPassword } from '@/app/lib/auth'
import prisma from '@/app/lib/prisma'
import { sendSMS, smsWelcomeReseller } from '@/app/lib/sms'
import { createRequiredAuditLog, formatMemberId, getClientInfo } from '@/app/lib/auditLog'

class WelcomeSmsError extends Error {
  constructor(message: string, public status: number) { super(message) }
}

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser()
    if (!user || !['admin', 'city'].includes(user.role)) return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 })
    if (user.is_admin_delegate || (user.is_staff && !user.permissions?.includes('register_reseller'))) {
      return NextResponse.json({ error: 'Your account cannot send registration credentials.' }, { status: 403 })
    }
    const { reseller_id, temporary_password } = await req.json().catch(() => ({}))
    if (typeof reseller_id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(reseller_id)) {
      return NextResponse.json({ error: 'A valid reseller is required.' }, { status: 400 })
    }
    if (typeof temporary_password !== 'string' || !/^[\x20-\x7E]{6,72}$/.test(temporary_password)) {
      return NextResponse.json({ error: 'The original registration password is unavailable. Use the approved password reset process; do not create another account.' }, { status: 400 })
    }
    const actorId = user.actor_id || user.id
    const auditActor = {
      user_id: actorId, user_name: user.actor_name || user.full_name || user.username,
      user_role: user.is_staff ? 'staff' : user.role,
      member_id: formatMemberId(actorId, user.is_staff ? 'staff' : user.role),
      category: 'reseller' as const, ...getClientInfo(req),
    }
    // Serialize the password check and send claim. Plaintext is never persisted;
    // sending an SMS must not reset the password or create a setup token.
    const reseller = await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${reseller_id}::text AND created_by = ${user.id}::text FOR UPDATE`
      const account = await tx.user.findFirst({
        where: {
          id: reseller_id, role: 'reseller', status: 'active', login_disabled: false,
          created_by: user.id, created_at: { gte: new Date(Date.now() - 30 * 60 * 1000) },
          password_change_required: true,
          ...(user.role === 'city' && { reseller_profile: { is: { city_dist_id: user.id } } }),
        },
        select: {
          id: true, full_name: true, username: true, mobile: true, password_hash: true,
          reseller_profile: { select: { package: { select: { name: true } } } },
        },
      })
      if (!account) throw new WelcomeSmsError('This account is not eligible for a new-registration credential SMS. Use the approved password reset process if needed.', 404)
      if (!account.mobile) throw new WelcomeSmsError('The reseller has no registered mobile number.', 400)
      if (!await verifyPassword(temporary_password, account.password_hash)) {
        throw new WelcomeSmsError('The password does not match this registration. No SMS was sent and the account was not changed.', 409)
      }
      const recovery = await tx.passwordResetToken.findFirst({ where: { user_id: account.id, used_at: null, expires_at: { gt: new Date() } }, select: { id: true } })
      if (recovery) throw new WelcomeSmsError('Password setup or recovery is already in progress for this account. Contact Admin before sending credentials.', 409)
      const previous = await tx.auditLog.findFirst({
        where: { activity_type: 'reseller_welcome_sms_requested', metadata: { path: ['reseller_id'], equals: account.id } }, select: { id: true },
      })
      if (previous) throw new WelcomeSmsError('A welcome SMS was already requested. Check the registered mobile or contact Admin before retrying; do not register the account again.', 409)
      await createRequiredAuditLog(tx, {
        ...auditActor, activity_type: 'reseller_welcome_sms_requested',
        description: 'Requested the original registration credentials by SMS after password verification.',
        metadata: { reseller_id: account.id }, risk_level: 'medium', status: 'under_review',
      })
      return account
    })
    const result = await sendSMS(reseller.mobile!, smsWelcomeReseller({
      full_name: reseller.full_name, username: reseller.username,
      package_name: reseller.reseller_profile?.package?.name || 'Starter', password: temporary_password,
    }))
    try {
      await createRequiredAuditLog(prisma, {
        ...auditActor, activity_type: 'reseller_welcome_sms_result',
        description: result.success ? 'Welcome SMS accepted by provider; delivery is not yet confirmed.' : 'Welcome SMS acceptance was not confirmed; account remains registered.',
        metadata: { reseller_id: reseller.id, provider_accepted: result.success },
        risk_level: result.success ? 'medium' : 'warning', status: result.success ? 'completed' : 'failed',
      })
    } catch {
      console.error('[WELCOME SMS OUTCOME AUDIT UNAVAILABLE]')
    }
    if (!result.success) return NextResponse.json({ error: 'The account is registered, but SMS sending was not confirmed. Contact Admin to check delivery before retrying.' }, { status: 502 })
    return NextResponse.json({ success: true, message: 'The welcome SMS with username and temporary password was accepted for sending. Delivery may take a moment.' })
  } catch (error) {
    if (error instanceof WelcomeSmsError) return NextResponse.json({ error: error.message }, { status: error.status })
    console.error('[WELCOME SMS REQUEST FAILED]')
    return NextResponse.json({ error: 'SMS could not be confirmed. The account remains registered; contact Admin before retrying.' }, { status: 500 })
  }
}
