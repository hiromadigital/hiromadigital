import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import vm from 'node:vm'
import ts from 'typescript'
import { smsWelcomeReseller } from '../src/app/lib/sms'

const id = '00000000-0000-4000-8000-000000000001'
const temporary = 'fixture-only-password'
function harness(options: { user?: unknown; eligible?: boolean; recovery?: boolean; providerAccepted?: boolean } = {}) {
  const audits: any[] = [], sends: any[] = []
  let requested = false
  const account = { id, full_name: 'Fixture Member', username: 'fixture.member', mobile: '09000000000', password_hash: 'fixture-hash', reseller_profile: { package: { name: 'Starter' } } }
  const owner = { id: 'owner', role: 'city', username: 'owner', full_name: 'Owner' }
  const tx = {
    $queryRaw: async () => [{ id }],
    user: { findFirst: async (query: any) => options.eligible === false ? null : query.where.created_by === 'owner' ? account : null },
    passwordResetToken: { findFirst: async () => options.recovery ? { id: 'recovery' } : null },
    auditLog: { findFirst: async () => requested ? { id: 'requested' } : null },
  }
  const prisma = { ...tx, $transaction: async (action: any) => action(tx) }
  const mocks: Record<string, unknown> = {
    'next/server': { NextResponse: { json: (body: unknown, init?: ResponseInit) => new Response(JSON.stringify(body), init) } },
    '@/app/lib/auth': { getCurrentUser: async () => 'user' in options ? options.user : owner, verifyPassword: async (plain: string, hash: string) => plain === temporary && hash === account.password_hash },
    '@/app/lib/prisma': { default: prisma },
    '@/app/lib/sms': { smsWelcomeReseller, sendSMS: async (mobile: string, text: string) => { sends.push({ mobile, text }); return { success: options.providerAccepted !== false } } },
    '@/app/lib/auditLog': {
      formatMemberId: () => 'fixture-member-id', getClientInfo: () => ({}),
      createRequiredAuditLog: async (_db: unknown, params: any) => { audits.push(params); if (params.activity_type === 'reseller_welcome_sms_requested') requested = true },
    },
  }
  const output = ts.transpileModule(readFileSync('src/app/api/city/resellers/send-welcome-sms/route.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  const exports: any = {}
  const localRequire = createRequire(import.meta.url)
  vm.runInThisContext(`(function(exports,require){${output}\n})`)(exports, (name: string) => name in mocks ? mocks[name] : localRequire(name))
  return {
    sends, audits,
    request: async (password = temporary) => exports.POST({ json: async () => ({ reseller_id: id, temporary_password: password }) }) as Promise<Response>,
  }
}

test('welcome SMS contains registered credentials and homepage, without setup link or plaintext audit evidence', async () => {
  const h = harness()
  const response = await h.request()
  assert.equal(response.status, 200)
  assert.equal(h.sends.length, 1)
  assert.equal(h.sends[0].text, `Welcome to HIROMA, Fixture! Your account has been successfully activated.\n\nPackage: Starter\nUsername: fixture.member\nTemporary password: ${temporary}\nVisit https://hiromadigital.com to log in.\n\nChange your password after signing in. Never share your login credentials. Welcome to the HIROMA Digital Community.`)
  assert.doesNotMatch(JSON.stringify(h.audits), /fixture-only-password|fixture-hash/)
  assert.match((await response.json()).message, /accepted for sending/)
  assert.equal((await h.request()).status, 409)
  assert.equal(h.sends.length, 1)
})
test('wrong password and an expired or changed account cannot send credential SMS', async () => {
  const h = harness()
  assert.equal((await h.request('wrong-password')).status, 409)
  assert.equal(h.sends.length, 0)
  assert.equal(h.audits.length, 0)
  assert.equal((await harness({ eligible: false }).request()).status, 404)
})
test('active recovery prevents conflicting credential delivery', async () => {
  const h = harness({ recovery: true })
  assert.equal((await h.request()).status, 409)
  assert.equal(h.sends.length, 0)
})
test('missing credentials and message-injection input are rejected before sending', async () => {
  for (const password of ['', 'password\nUsername: forged', 'x'.repeat(73)]) {
    const h = harness()
    assert.equal((await h.request(password)).status, 400)
    assert.equal(h.sends.length, 0)
  }
})
test('provider failure preserves the account and does not allow an uncertain duplicate send', async () => {
  const h = harness({ providerAccepted: false })
  assert.equal((await h.request()).status, 502)
  assert.equal((await h.request()).status, 409)
  assert.equal(h.sends.length, 1)
  assert.equal(h.audits.at(-1).metadata.provider_accepted, false)
})
test('unauthorized, delegated admin and staff without registration permission cannot send credentials', async () => {
  for (const [user, status] of [[null, 401], [{ role: 'admin', is_admin_delegate: true }, 403], [{ role: 'city', is_staff: true, permissions: [] }, 403]] as const) {
    const h = harness({ user })
    assert.equal((await h.request()).status, status)
    assert.equal(h.sends.length, 0)
  }
})
