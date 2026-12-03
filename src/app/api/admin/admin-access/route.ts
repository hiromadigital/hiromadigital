import { NextRequest, NextResponse } from 'next/server'
import { randomUUID } from 'node:crypto'
import { Prisma } from '@prisma/client'
import { getCurrentUser, hashPassword } from '@/app/lib/auth'
import { isAdminAccessRole, isAdminOwner } from '@/app/lib/adminAccessPolicy'
import { createRequiredAuditLog, getClientInfo } from '@/app/lib/auditLog'
import { withAdminActivity } from '@/app/lib/adminActivity'
import prisma from '@/app/lib/prisma'

function failure(error: unknown) {
  console.error('[ADMIN ACCESS]', error)
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2002') return NextResponse.json({ error: 'Username is already in use.' }, { status: 409 })
    if (error.code === 'P2021' || error.code === 'P2022') return NextResponse.json({ error: 'Admin Access requires its database migration before use.' }, { status: 503 })
  }
  return NextResponse.json({ error: 'Unable to manage admin access.' }, { status: 500 })
}

export async function GET() {
  try {
    const owner = await getCurrentUser()
    if (!isAdminOwner(owner)) return NextResponse.json({ error: 'Owner access required.' }, { status: 403 })
    const accounts = await prisma.adminAccessAccount.findMany({ where: { owner_id: owner!.id }, orderBy: { created_at: 'desc' } })
    const users = await prisma.user.findMany({ where: { id: { in: accounts.map(account => account.user_id) } }, select: { id: true, full_name: true, username: true, email: true, mobile: true, status: true } })
    const byId = new Map(users.map(user => [user.id, user]))
    return NextResponse.json({ owner: { full_name: owner!.full_name, username: owner!.username }, accounts: accounts.map(account => ({ ...account, user: byId.get(account.user_id) })) }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) { return failure(error) }
}

export async function POST(request: NextRequest) {
  return withAdminActivity(request, async () => {
    try {
      const owner = await getCurrentUser()
      if (!isAdminOwner(owner)) return NextResponse.json({ error: 'Owner access required.' }, { status: 403 })
      const body = await request.json()
      const full_name = typeof body.full_name === 'string' ? body.full_name.trim() : ''
      const username = typeof body.username === 'string' ? body.username.trim().toLowerCase() : ''
      const mobile = typeof body.mobile === 'string' ? body.mobile.trim() : ''
      const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() || null : null
      const password = typeof body.password === 'string' ? body.password : ''
      if (!full_name || full_name.length > 150 || !/^[a-z0-9._-]{3,60}$/.test(username) || !mobile || mobile.length > 30 || password.length < 12 || password.length > 128 || !isAdminAccessRole(body.access_role)) {
        return NextResponse.json({ error: 'Enter a name, valid username, mobile, role, and a password of 12–128 characters.' }, { status: 400 })
      }
      const password_hash = await hashPassword(password)
      const account = await prisma.$transaction(async tx => {
        const user = await tx.user.create({ data: { member_id: `AA-${randomUUID()}`, full_name, username, mobile, email, password_hash, role: 'admin', admin_access_managed: true, created_by: owner!.id } })
        const profile = await tx.adminAccessAccount.create({ data: { user_id: user.id, owner_id: owner!.id, access_role: body.access_role } })
        await createRequiredAuditLog(tx, { user_id: owner!.id, user_name: owner!.full_name, user_role: 'admin', category: 'admin', activity_type: 'admin_account_created', description: 'Created a separate governance admin account.', metadata: { target_id: user.id, after: { username, full_name, access_role: profile.access_role, is_active: true } }, risk_level: 'high', status: 'completed', ...getClientInfo(request) })
        return { user_id: user.id, access_role: profile.access_role }
      })
      return NextResponse.json({ account }, { status: 201 })
    } catch (error) { return failure(error) }
  })
}

export async function PATCH(request: NextRequest) {
  return withAdminActivity(request, async () => {
    try {
      const owner = await getCurrentUser()
      if (!isAdminOwner(owner)) return NextResponse.json({ error: 'Owner access required.' }, { status: 403 })
      const body = await request.json()
      if (typeof body.user_id !== 'string' || (body.access_role !== undefined && !isAdminAccessRole(body.access_role)) || (body.is_active !== undefined && typeof body.is_active !== 'boolean')) return NextResponse.json({ error: 'Invalid account update.' }, { status: 400 })
      if (body.access_role === undefined && body.is_active === undefined) return NextResponse.json({ error: 'Choose a role or account status.' }, { status: 400 })
      const result = await prisma.$transaction(async tx => {
        await tx.$queryRaw`SELECT user_id FROM admin_access_accounts WHERE user_id = ${body.user_id} AND owner_id = ${owner!.id} FOR UPDATE`
        const before = await tx.adminAccessAccount.findFirst({ where: { user_id: body.user_id, owner_id: owner!.id } })
        if (!before) return null
        const after = await tx.adminAccessAccount.update({ where: { user_id: before.user_id }, data: { ...(body.access_role !== undefined && { access_role: body.access_role }), ...(body.is_active !== undefined && { is_active: body.is_active }) } })
        await tx.user.update({ where: { id: before.user_id }, data: { password_changed_at: new Date(), ...(body.is_active !== undefined && { status: body.is_active ? 'active' : 'inactive' }) } })
        await createRequiredAuditLog(tx, { user_id: owner!.id, user_name: owner!.full_name, user_role: 'admin', category: 'admin', activity_type: 'admin_account_access_updated', description: 'Changed admin role or account status and invalidated existing sessions.', metadata: { target_id: before.user_id, before: { access_role: before.access_role, is_active: before.is_active }, after: { access_role: after.access_role, is_active: after.is_active } }, risk_level: 'high', status: 'completed', ...getClientInfo(request) })
        return after
      })
      if (!result) return NextResponse.json({ error: 'Admin account not found.' }, { status: 404 })
      return NextResponse.json({ success: true })
    } catch (error) { return failure(error) }
  })
}
