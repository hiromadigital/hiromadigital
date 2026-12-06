import { NextRequest, NextResponse } from 'next/server'
import prisma from '@/app/lib/prisma'
import {
  deleteTwoFactorChallengeCookie,
  getDashboardRoute,
  getTwoFactorChallenge,
  JWTPayload,
  UserRole,
  setAuthCookie,
  signToken,
} from '@/app/lib/auth'
import { verifyResellerSecurityPin } from '@/app/lib/resellerSecurityPin'
import { createRequiredAuditLog, createAuditLog, formatMemberId, getClientInfo } from '@/app/lib/auditLog'
import { isSecurityPinEligibleRole } from '@/app/lib/securityPinPolicy'
import { isAccountSessionCurrent } from '@/app/lib/accountSession'
import { canCompleteMaintenanceSecurityPin } from '@/app/lib/maintenancePolicy'
import { getMaintenanceState } from '@/app/lib/maintenanceMode'
import { requestHostname, isRoleAllowedOnHost } from '@/app/lib/portalDomain'

export async function POST(req: NextRequest) {
  const { ip_address, device } = getClientInfo(req)
  try {
    const challenge = await getTwoFactorChallenge()
    if (!challenge || !isSecurityPinEligibleRole(challenge.role)) {
      return NextResponse.json({ error: 'Your sign-in verification has expired. Please sign in again.' }, { status: 401 })
    }
    if (!isRoleAllowedOnHost(requestHostname(req),challenge.role)) {
      await deleteTwoFactorChallengeCookie()
      return NextResponse.json({error:'This account cannot use this portal domain.'},{status:403})
    }

    try {
      const maintenance = await getMaintenanceState()
      if (!canCompleteMaintenanceSecurityPin({ active: maintenance.enabled, challengeRole: challenge.role }) || (maintenance.enabled && challenge.is_admin_delegate)) {
        await deleteTwoFactorChallengeCookie()
        createAuditLog({
          user_id: challenge.id,
          user_name: challenge.full_name,
          user_role: challenge.role,
          member_id: formatMemberId(challenge.id, challenge.role),
          activity_type: 'maintenance_login_blocked',
          category: 'auth',
          description: 'Security PIN sign-in completion was paused by maintenance mode.',
          ip_address,
          device,
          risk_level: 'low',
          status: 'failed',
        })
        return NextResponse.json({ error: maintenance.message }, { status: 503 })
      }
    } catch (maintenanceError) {
      console.error('[LOGIN PIN MAINTENANCE CHECK ERROR]', maintenanceError)
      await deleteTwoFactorChallengeCookie()
      return NextResponse.json(
        { error: 'Hiroma is temporarily unavailable. Please try again later.' },
        { status: 503 },
      )
    }

    const { pin } = await req.json()
    const verified = await verifyResellerSecurityPin(challenge.id, pin)
    if (!verified.valid) {
      return NextResponse.json({ error: verified.error || 'Incorrect security PIN.' }, { status: verified.locked ? 429 : 401 })
    }

    const user = await prisma.user.findUnique({
      where: { id: challenge.id },
      select: {
        id: true,
        username: true,
        full_name: true,
        role: true,
        status: true,
        login_disabled: true,
        password_changed_at: true,
      },
    })
    if (
      !user ||
      user.status !== 'active' ||
      user.login_disabled ||
      !isSecurityPinEligibleRole(user.role) ||
      user.role !== challenge.role ||
      !isAccountSessionCurrent(challenge, user.password_changed_at)
    ) {
      await deleteTwoFactorChallengeCookie()
      return NextResponse.json({ error: 'Your account is not available for sign-in.' }, { status: 403 })
    }

    const payload: JWTPayload = {
      id: user.id,
      username: user.username,
      role: user.role as UserRole,
      full_name: user.full_name,
    }
    await createRequiredAuditLog(prisma, {
      user_id: user.id,
      user_name: user.full_name,
      user_role: user.role,
      member_id: formatMemberId(user.id, user.role),
      activity_type: 'login',
      category: 'auth',
      description: `${user.full_name} completed security PIN verification and logged in successfully`,
      ip_address,
      device,
      risk_level: 'low',
      status: 'normal',
    })

    await setAuthCookie(await signToken(payload))
    await deleteTwoFactorChallengeCookie()

    return NextResponse.json({ success: true, redirect: getDashboardRoute(user.role as UserRole) })
  } catch (error) {
    console.error('[LOGIN PIN ERROR]', error)
    return NextResponse.json({ error: 'Something went wrong. Please try again.' }, { status: 500 })
  }
}
