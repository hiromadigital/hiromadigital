import { withAdminActivity } from '@/app/lib/adminActivity'
import { NextRequest, NextResponse } from 'next/server'
import { Resend } from 'resend'
import { getCurrentUser } from '@/app/lib/auth'
import prisma from '@/app/lib/prisma'
import { createPasswordResetToken, escapeEmailHtml, PASSWORD_RESET_TTL_MS } from '@/app/lib/passwordReset'
import {
  getSensitiveResellerPinFailure,
  isSensitiveResellerPinAccepted,
  verifyResellerSecurityPin,
} from '@/app/lib/resellerSecurityPin'
import { createRequiredAuditLog, formatMemberId, getClientInfo } from '@/app/lib/auditLog'
import { ApplicationUrlConfigurationError, resolveResellerApplicationUrl } from '@/app/lib/applicationUrl'

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return withAdminActivity(req, async () => {
  try {
    const admin = await getCurrentUser()
    if (!admin || admin.role !== 'admin' || admin.is_staff) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    const { security_pin } = await req.json().catch(() => ({}))
    const pinVerification = await verifyResellerSecurityPin(admin.id, security_pin)
    if (!isSensitiveResellerPinAccepted(pinVerification)) {
      const failure = getSensitiveResellerPinFailure(pinVerification)
      return NextResponse.json({ error: failure.error }, { status: failure.status })
    }
    const { id } = await params
    const reseller = await prisma.user.findFirst({ where: { id, role: 'reseller' }, select: { id: true, full_name: true, email: true } })
    if (!reseller) return NextResponse.json({ error: 'Reseller not found.' }, { status: 404 })
    if (!reseller.email) return NextResponse.json({ error: 'This reseller has no registered email address.' }, { status: 400 })
    const apiKey = process.env.RESEND_API_KEY
    const from = process.env.EMAIL_FROM
    if (!apiKey || !from) return NextResponse.json({ error: 'Email delivery is not configured yet. Add RESEND_API_KEY and EMAIL_FROM to .env after domain verification.' }, { status: 503 })
    let baseUrl: string
    try {
      baseUrl = resolveResellerApplicationUrl({
        configuredUrl: process.env.APP_URL,
        vercelProductionUrl: process.env.VERCEL_PROJECT_PRODUCTION_URL,
        requestOrigin: req.nextUrl.origin,
        production: process.env.NODE_ENV === 'production',
      })
    } catch (error) {
      if (!(error instanceof ApplicationUrlConfigurationError)) throw error
      console.error('[PASSWORD RESET APP URL CONFIGURATION ERROR]', error.message)
      return NextResponse.json({ error: 'Password-reset email delivery is not configured safely.' }, { status: 503 })
    }

    const { token, tokenHash } = createPasswordResetToken()
    const reset = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${reseller.id}::text FOR UPDATE`
      await tx.passwordResetToken.deleteMany({ where: { user_id: reseller.id, used_at: null } })
      const created = await tx.passwordResetToken.create({ data: { user_id: reseller.id, token_hash: tokenHash, expires_at: new Date(Date.now() + PASSWORD_RESET_TTL_MS), requested_by: admin.id } })
      await createRequiredAuditLog(tx, {
        user_id: admin.id,
        user_name: admin.full_name,
        user_role: 'admin',
        member_id: formatMemberId(admin.id, 'admin'),
        activity_type: 'reseller_password_reset_requested',
        category: 'reseller',
        description: 'Admin owner created a reseller password-reset request with the Security PIN.',
        metadata: { reseller_id: reseller.id },
        risk_level: 'high',
        status: 'completed',
        ...getClientInfo(req),
      })
      return created
    })
    const link = `${baseUrl}/reset-password?token=${encodeURIComponent(token)}`
    const safeName = escapeEmailHtml(reseller.full_name)
    const templateId = process.env.RESEND_PASSWORD_RESET_TEMPLATE_ID
    const resend = new Resend(apiKey)
    const { error } = templateId
      ? await resend.emails.send({
          from,
          to: [reseller.email],
          template: {
            id: templateId,
            variables: {
              USER_NAME: reseller.full_name,
              EXPIRY_HOURS: PASSWORD_RESET_TTL_MS / (60 * 60 * 1000),
              RESET_URL: link,
              CURRENT_YEAR: String(new Date().getFullYear()),
            },
          },
        })
      : await resend.emails.send({
          from, to: [reseller.email], subject: 'Reset your Hiroma password',
          html: `<div style="font-family:Arial,sans-serif;color:#0D1B3E"><h2>Reset your password</h2><p>Hello ${safeName},</p><p>An administrator requested a password reset for your Hiroma account.</p><p><a href="${link}" style="display:inline-block;background:#C9A84C;color:#fff;padding:12px 18px;border-radius:8px;text-decoration:none">Set a new password</a></p><p>This link expires in 30 minutes and can be used only once.</p></div>`,
        })
    if (error) {
      await prisma.passwordResetToken.delete({ where: { id: reset.id } }).catch(() => undefined)
      console.error('[RESEND PASSWORD RESET DELIVERY ERROR]', error)
      return NextResponse.json({
        error: error.message
          ? `Email delivery failed: ${error.message}`
          : 'Unable to send the reset email. Please try again.',
      }, { status: 502 })
    }
    return NextResponse.json({ success: true, message: `A password-reset link was sent to ${reseller.email}.` })
  } catch (error) {
    console.error('[ADMIN RESELLER PASSWORD RESET ERROR]', error)
    const message = error instanceof Error ? error.message : ''
    return NextResponse.json({
      error: message
        ? `Password-reset request failed: ${message}`
        : 'Unable to create the password reset request.',
    }, { status: 500 })
  }

  })
}
