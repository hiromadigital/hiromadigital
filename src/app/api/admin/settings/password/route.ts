import { withAdminActivity } from '@/app/lib/adminActivity'
import { NextRequest, NextResponse } from 'next/server'
import { deleteAuthCookie, getCurrentUser, verifyPassword, hashPassword } from '@/app/lib/auth'
import prisma from '@/app/lib/prisma'
import { createRequiredAuditLog, getClientInfo } from '@/app/lib/auditLog'

export async function PATCH(req: NextRequest) {
  return withAdminActivity(req, async () => {
  try {
    const user = await getCurrentUser()
    if (!user || user.role !== 'admin' || user.is_staff) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const { current_password, new_password } = await req.json()

    if (!current_password || !new_password) {
      return NextResponse.json(
        { error: 'Both current and new password are required.' },
        { status: 400 }
      )
    }

    if (new_password.length < 8) {
      return NextResponse.json(
        { error: 'New password must be at least 8 characters.' },
        { status: 400 }
      )
    }

    // ── Get current password hash ──
    const dbUser = await prisma.user.findUnique({
      where: { id: user.id },
      select: { password_hash: true },
    })

    if (!dbUser) {
      return NextResponse.json({ error: 'User not found.' }, { status: 404 })
    }

    // ── Verify current password ──
    const isValid = await verifyPassword(current_password, dbUser.password_hash)
    if (!isValid) {
      return NextResponse.json(
        { error: 'Current password is incorrect.' },
        { status: 400 }
      )
    }

    // ── Hash and update new password ──
    const newHash = await hashPassword(new_password)
    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: { password_hash: newHash, password_changed_at: new Date() },
      })
      await createRequiredAuditLog(tx, {
        user_id: user.id, user_name: user.full_name, user_role: 'admin',
        activity_type: 'password_changed', category: 'auth',
        description: 'Admin changed their password; existing sessions were invalidated.',
        metadata: { target_id: user.id }, risk_level: 'high', status: 'completed', ...getClientInfo(req),
      })
    })
    await deleteAuthCookie()

    return NextResponse.json({
      success: true,
      message: 'Password updated successfully. Sign in again on this device.',
    })
  } catch (error) {
    console.error('[SETTINGS PASSWORD ERROR]', error)
    return NextResponse.json({ error: 'Something went wrong.' }, { status: 500 })
  }

  })
}
