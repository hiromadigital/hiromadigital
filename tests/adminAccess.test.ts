import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'
import { isAdminOwner, isAdminAccessRole, canDelegateAccess, ADMIN_VIEW_PERMISSIONS } from '../src/app/lib/adminAccessPolicy'
import { adminActorMetadata } from '../src/app/lib/adminAuditPolicy'

function load(file: string, mocks: Record<string, unknown>) {
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText
  const exports = {}
  const fn = vm.runInThisContext(`(function(exports, require, process) {${code}\n})`)
  fn(exports, (name: string) => { if (!(name in mocks)) throw new Error('Unexpected import: ' + name); return mocks[name] }, { env: { JWT_SECRET: 'x'.repeat(40) } })
  return exports as any
}

test('employee staff and delegated admins cannot manage admin accounts', () => {
  assert.equal(isAdminOwner({ role: 'admin' }), true)
  assert.equal(isAdminOwner({ role: 'admin', is_staff: true }), false)
  assert.equal(isAdminOwner({ role: 'admin', is_admin_delegate: true }), false)
  assert.equal(isAdminOwner({ role: 'city' }), false)
  assert.equal(isAdminOwner(null), false)
  assert.equal(isAdminAccessRole('owner'), false)
  assert.equal(isAdminAccessRole('viewer'), true)
  assert.equal(isAdminAccessRole('maker'), true)
  assert.equal(isAdminAccessRole('approver'), true)
})
test('delegated admin direct writes remain blocked outside dedicated self-service and approvals', () => {
  for (const path of ['/api/admin/products', '/api/admin/payouts', '/api/admin/settings', '/api/payment-methods', '/api/pin-requests']) {
    for (const method of ['POST','PATCH','PUT','DELETE']) assert.equal(canDelegateAccess(path, method), false)
  }
  for (const path of ['/api/admin/admin-access', '/dashboard/admin/admin-access', '/api/admin/support-staff', '/api/admin/maintenance', '/api/admin/new-feature']) assert.equal(canDelegateAccess(path, 'GET'), false)
  assert.equal(canDelegateAccess('/dashboard/admin', 'GET'), true)
  assert.equal(canDelegateAccess('/api/admin/audit-logs', 'GET'), true)
  assert.equal(canDelegateAccess('/api/admin/products', 'GET'), true)
  assert.equal(canDelegateAccess('/api/auth/me', 'GET'), true)
  assert.equal(canDelegateAccess('/api/auth/logout', 'POST'), true)
  assert.equal(canDelegateAccess('/api/auth/passkey/register/verify', 'POST'), false)
  assert.equal(canDelegateAccess('/api/admin/account-security', 'PATCH'), true)
  assert.equal(canDelegateAccess('/dashboard/admin/account-security', 'GET'), true)
  assert.ok(ADMIN_VIEW_PERMISSIONS.every(permission => permission.endsWith(':view')))
})
test('governance admin audit identity is distinct from employee staff', () => {
  const actor = adminActorMetadata({ id: 'owner', username: 'maria', full_name: 'Maria', role: 'admin', is_admin_delegate: true, admin_access_role: 'viewer', actor_id: 'admin-maria', actor_name: 'Maria', actor_username: 'maria', owner_id: 'owner' })
  assert.equal(actor.actor_role, 'viewer')
  assert.equal(actor.actor_id, 'admin-maria')
  assert.equal(actor.owner_id, 'owner')
})

function session(profile: any, path = '/api/admin/products', method = 'GET') {
  const principal = { id: 'delegated', username: 'maria', full_name: 'Maria', role: 'admin', is_admin_delegate: true }
  return load('src/app/lib/auth.ts', {
    bcryptjs: { default: {} },
    jose: { jwtVerify: async () => ({ payload: principal }), SignJWT: class {} },
    'next/headers': { cookies: async () => ({ get: () => ({ value: 'signed-token' }) }), headers: async () => new Headers({ 'x-hiroma-request-path': path, 'x-hiroma-request-method': method }) },
    '@/app/lib/prisma': { default: { user: { findUnique: async ({ where }: any) => where.id === 'delegated' ? { role: 'admin', status: 'active', admin_access_managed: true, login_disabled: false } : { role: 'admin', status: 'active', login_disabled: false, admin_access_managed: false } }, adminAccessAccount: { findUnique: async () => profile } } },
    '@/app/lib/adminAccessPolicy': { ADMIN_VIEW_PERMISSIONS, canDelegateAccess, isAdminAccessRole },
    '@/app/lib/accountSession': { isAccountSessionCurrent: () => true },
    '@/app/lib/staffSession': { isFreshStaffSessionAuthorized: () => true },
  })
}
test('missing or inactive admin profiles fail closed instead of granting owner access', async () => {
  assert.equal(await session(null).getCurrentUser(), null)
  assert.equal(await session({ owner_id: 'owner', access_role: 'viewer', is_active: false }).getCurrentUser(), null)
})
test('fresh database role is used and direct writes are denied', async () => {
  const profile = { owner_id: 'owner', access_role: 'viewer', is_active: true }
  const current = await session(profile).getCurrentUser()
  assert.equal(current.actor_id, 'delegated')
  assert.equal(current.id, 'owner')
  assert.equal(current.is_staff, undefined)
  assert.equal(current.admin_access_role, 'viewer')
  profile.access_role = 'approver'
  assert.equal((await session(profile).getCurrentUser()).admin_access_role, 'approver')
  assert.equal(await session(profile, '/api/admin/products', 'PATCH').getCurrentUser(), null)
  assert.equal(await session(profile, '/api/admin/admin-access', 'GET').getCurrentUser(), null)
})
test('managed admin migration prevents privilege escalation through profile removal', () => {
  const migration = fs.readFileSync('prisma/migrations/20261202120000_add_separate_admin_access/migration.sql', 'utf8')
  assert.match(migration, /guard_managed_admin_identity/)
  assert.match(migration, /OLD\."admin_access_managed" AND NOT NEW\."admin_access_managed"/)
  assert.match(migration, /'maker', 'approver', 'viewer'/)
  assert.match(migration, /ON DELETE RESTRICT/)
})


function accountsApi(user: any) {
  const calls: any[] = []
  const tx = {
    user: { create: async ({ data }: any) => { calls.push({ kind: 'user', data }); return { ...data, id: 'new-admin' } } },
    adminAccessAccount: { create: async ({ data }: any) => { calls.push({ kind: 'admin', data }); return data } },
  }
  const api = load('src/app/api/admin/admin-access/route.ts', {
    'next/server': { NextResponse: { json: (value: unknown, init?: ResponseInit) => Response.json(value, init) } },
    'node:crypto': { randomUUID: () => 'test-unique-id' },
    '@prisma/client': { Prisma: { PrismaClientKnownRequestError: class extends Error {} } },
    '@/app/lib/auth': { getCurrentUser: async () => user, hashPassword: async () => 'password-hash' },
    '@/app/lib/adminAccessPolicy': { isAdminOwner, isAdminAccessRole },
    '@/app/lib/adminActivity': { withAdminActivity: async (_request: unknown, action: any) => action() },
    '@/app/lib/auditLog': { getClientInfo: () => ({}), createRequiredAuditLog: async (db: any, event: any) => { assert.equal(db, tx); calls.push({ kind: 'audit', event }) } },
    '@/app/lib/prisma': { default: { $transaction: async (action: any) => action(tx) } },
  })
  return { api, calls }
}

test('new governance account is an admin identity, never employee staff', async () => {
  const { api, calls } = accountsApi({ id: 'owner', full_name: 'Owner', role: 'admin' })
  const response = await api.POST({ json: async () => ({ full_name: 'Maria', username: 'maria', mobile: '09123456789', password: 'a-unique-long-password', access_role: 'viewer', owner_id: 'forged-owner' }) })
  assert.equal(response.status, 201)
  assert.equal(calls[0].data.role, 'admin')
  assert.equal(calls[0].data.admin_access_managed, true)
  assert.equal(calls[1].data.owner_id, 'owner')
  assert.equal(calls[2].event.activity_type, 'admin_account_created')
  assert.ok(!JSON.stringify(calls[2].event).includes('a-unique-long-password'))
  assert.ok(!JSON.stringify(await response.json()).includes('password-hash'))
})
test('only the owner can create admin accounts; forged roles are rejected', async () => {
  for (const principal of [null, { role: 'admin', is_staff: true }, { role: 'admin', is_admin_delegate: true }]) {
    const { api, calls } = accountsApi(principal)
    assert.equal((await api.POST({ json: async () => ({}) })).status, 403)
    assert.equal(calls.length, 0)
  }
  const { api, calls } = accountsApi({ id: 'owner', role: 'admin' })
  assert.equal((await api.POST({ json: async () => ({ full_name: 'Maria', username: 'maria', mobile: '123', password: 'valid-long-password', access_role: 'owner' }) })).status, 400)
  assert.equal(calls.length, 0)
})
test('delegated password self-service updates the actor, never the owner', async () => {
  let target: string | undefined
  const tx = { user: { updateMany: async ({ where }: any) => { target = where.id; return { count: 1 } } } }
  const { PATCH } = load('src/app/api/admin/account-security/route.ts', {
    'next/server': { NextResponse: { json: (value: unknown, init?: ResponseInit) => Response.json(value, init) } },
    '@/app/lib/auth': { getCurrentUser: async () => ({ id: 'owner', actor_id: 'viewer', full_name: 'Maria', role: 'admin', is_admin_delegate: true }), verifyPassword: async () => true, hashPassword: async () => 'new-hash', deleteAuthCookie: async () => {} },
    '@/app/lib/adminActivity': { withAdminActivity: async (_request: unknown, action: any) => action() },
    '@/app/lib/auditLog': { getClientInfo: () => ({}), createRequiredAuditLog: async (db: any, event: any) => { assert.equal(db, tx); assert.equal(event.user_id, 'viewer') } },
    '@/app/lib/prisma': { default: { user: { findUniqueOrThrow: async ({ where }: any) => { assert.equal(where.id, 'viewer'); return { password_hash: 'old-hash' } } }, $transaction: async (action: any) => action(tx) } },
  })
  assert.equal((await PATCH({ json: async () => ({ current_password: 'old-password', new_password: 'a-new-long-password', user_id: 'owner' }) })).status, 200)
  assert.equal(target, 'viewer')
})
