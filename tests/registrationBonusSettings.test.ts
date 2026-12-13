import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'
import { isAdminOwner } from '../src/app/lib/adminAccessPolicy'
import { validateRegistrationBonusPolicy } from '../src/app/lib/registrationBonusPolicy'

function harness(options: { user?: unknown; ready?: boolean; pin?: boolean; stale?: boolean } = {}) {
  const audits: any[] = []
  let writes = 0
  const owner = { id: 'owner', role: 'admin', full_name: 'Fixture Owner' }
  const tx = { $executeRaw: async () => 1, $queryRaw: async (sql: TemplateStringsArray) => {
    if (sql.join('').includes('INSERT INTO')) { writes++; return [{ id: 'policy', effective_at: new Date(Date.now() + 300_000) }] }
    return options.stale ? [{ id: 'another-policy' }] : []
  } }
  const mocks: Record<string, unknown> = {
    'next/server': { NextResponse: { json: (body: unknown, init?: ResponseInit) => new Response(JSON.stringify(body),init) } },
    '@/app/lib/auth': { getCurrentUser: async () => 'user' in options ? options.user : owner },
    '@/app/lib/adminAccessPolicy': { isAdminOwner },
    '@/app/lib/adminActivity': { withAdminActivity: async (_req: unknown, action: () => unknown) => action() },
    '@/app/lib/auditLog': { createRequiredAuditLog: async (_tx: unknown, row: unknown) => { audits.push(row) }, getClientInfo: () => ({}) },
    '@/app/lib/resellerSecurityPin': { verifyResellerSecurityPin: async () => options.pin !== false,
      isSensitiveResellerPinAccepted: (value: unknown) => value === true, getSensitiveResellerPinFailure: () => ({ error: 'Invalid Security PIN.', status: 403 }) },
    '@/app/lib/registrationBonusPolicy': { validateRegistrationBonusPolicy, registrationBonusPolicyReady: async () => options.ready !== false,
      REGISTRATION_BONUS_LOCK: 'registration-bonus-policy', REGISTRATION_BONUS_MIGRATION: 'fixture' },
    '@/app/lib/prisma': { default: { ...tx, $transaction: async (action: (db: unknown) => unknown) => action(tx) } },
  }
  const exports: any = {}
  const code = ts.transpileModule(readFileSync('src/app/api/admin/settings/registration-bonuses/route.ts','utf8'),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  vm.runInThisContext(`(function(exports,require){${code}\n})`)(exports,(name: string) => { if (!(name in mocks)) throw new Error(`Unexpected import: ${name}`); return mocks[name] })
  return { audits, writes: () => writes, get: () => exports.GET(),
    patch: (body: unknown, origin = 'https://admin.example.com') => exports.PATCH({ headers: new Headers({origin}),
      nextUrl: new URL('https://admin.example.com/api/admin/settings/registration-bonuses'), json: async () => body }) }
}
const body = () => ({ direct_referral_enabled: false, package_binary_enabled: false,
  apply_to_unused_pins: true, effective_at: new Date(Date.now()+300_000).toISOString(),
  expected_latest_id: null, reason: 'Approved registration-only policy', securityPin: '123456' })

test('only Admin owner can read or change registration bonus policy', async () => {
  for (const user of [null,{role:'city'},{role:'reseller'},{role:'admin',is_staff:true},
    {role:'admin',is_admin_delegate:true,admin_access_role:'approver'}]) {
    const h=harness({user})
    assert.equal((await h.get()).status,403)
    assert.equal((await h.patch(body())).status,403)
    assert.equal(h.writes(),0)
  }
})
test('registration policy rejects missing migration, cross-origin request, invalid PIN and stale save', async () => {
  for (const scenario of [{options:{ready:false},status:503},{options:{pin:false},status:403},{options:{stale:true},status:409}]) {
    const h=harness(scenario.options)
    assert.equal((await h.patch(body())).status,scenario.status)
    assert.equal(h.writes(),0)
  }
  const h=harness()
  assert.equal((await h.patch(body(),'https://attacker.example')).status,403)
  assert.equal((await h.patch({...body(),apply_to_unused_pins:false})).status,400)
  assert.equal(h.writes(),0)
})
test('owner policy change atomically records the exact new control flags and scope without storing Security PIN', async () => {
  const h=harness()
  assert.equal((await h.patch(body())).status,200)
  assert.equal(h.writes(),1)
  assert.equal(h.audits.length,1)
  assert.equal(h.audits[0].metadata.direct_referral_enabled,false)
  assert.equal(h.audits[0].metadata.package_binary_enabled,false)
  assert.equal(h.audits[0].metadata.applies_to_unused_pins,true)
  assert.equal(JSON.stringify(h.audits).includes('123456'),false)
})
