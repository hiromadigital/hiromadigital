import { NextRequest, NextResponse } from 'next/server'
import { getCurrentUser, verifyPassword, hashPassword, deleteAuthCookie } from '@/app/lib/auth'
import { createRequiredAuditLog, getClientInfo } from '@/app/lib/auditLog'
import { withAdminActivity } from '@/app/lib/adminActivity'
import prisma from '@/app/lib/prisma'

export async function PATCH(req: NextRequest) {
  return withAdminActivity(req, async () => {
    try {
      const user = await getCurrentUser()
      if (!user || user.role !== 'admin' || user.is_staff) return NextResponse.json({ error: 'Admin account required.' }, { status: 403 })
      const id = user.is_admin_delegate ? user.actor_id! : user.id
      const body = await req.json()
      if (typeof body.current_password !== 'string' || typeof body.new_password !== 'string' || body.new_password.length < 12 || body.new_password.length > 128 || body.current_password === body.new_password) return NextResponse.json({ error: 'Choose a different password of 12–128 characters.' }, { status: 400 })
      const current = await prisma.user.findUniqueOrThrow({ where: { id }, select: { password_hash: true } })
      if (!await verifyPassword(body.current_password, current.password_hash)) return NextResponse.json({ error: 'Current password is incorrect.' }, { status: 400 })
      const password_hash = await hashPassword(body.new_password)
      await prisma.$transaction(async tx => {
        const changed = await tx.user.updateMany({ where: { id, password_hash: current.password_hash }, data: { password_hash, password_changed_at: new Date(), password_change_required: false } })
        if (changed.count !== 1) throw new Error('Password changed concurrently.')
        await createRequiredAuditLog(tx, { user_id: id, user_name: user.actor_name || user.full_name, user_role: 'admin', activity_type: 'password_changed', category: 'auth', description: 'Admin changed their own password and invalidated existing sessions.', metadata: { target_id: id }, status: 'completed', risk_level: 'high', ...getClientInfo(req) })
      })
      await deleteAuthCookie()
      return NextResponse.json({ success: true })
    } catch { return NextResponse.json({ error: 'Unable to change password. Please try again.' }, { status: 500 }) }
  })
}
