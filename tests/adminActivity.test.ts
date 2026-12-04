import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import vm from 'node:vm'
import ts from 'typescript'
import { adminActorMetadata, redactAuditMetadata, auditDateRange, auditCsvCell } from '../src/app/lib/adminAuditPolicy'
import { adminAuditContext } from '../src/app/lib/adminAuditContext'

const owner = { id: 'owner', username: 'owner1', full_name: 'Owner One', role: 'admin' as const }
const staff = { ...owner, is_staff: true, actor_id: 'staff-1', actor_name: 'Maria', actor_username: 'maria', owner_id: 'owner' }
const localRequire = createRequire(import.meta.url)
function load(file: string, mocks: Record<string, unknown>) {
  const output = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  const exports = {}
  const fn = vm.runInThisContext(`(function(exports, require) { ${output}\n})`)
  fn(exports, (name: string) => name in mocks ? mocks[name] : localRequire(name))
  return exports as any
}
function activityHarness(user: unknown = staff, failAt = 0, path = '/api/admin/products') {
  const logs: any[] = []
  const { withAdminActivity } = load('src/app/lib/adminActivity.ts', {
    './auth': { getCurrentUser: async () => user },
    './adminAuditPolicy': { adminActorMetadata }, './adminAuditContext': { adminAuditContext },
    './auditLog': { getClientInfo: () => ({ ip_address: 'test-ip', device: 'Windows' }),
      createRequiredAuditLog: async (_db: unknown, event: any) => { logs.push(event); if (logs.length === failAt) throw new Error('audit unavailable') } },
    './prisma': { default: {} },
    'next/server': { NextResponse: { json: (data: unknown, init: ResponseInit) => Response.json(data, init) } },
  })
  const req = { method: 'PATCH', nextUrl: new URL(`https://test${path}?token=SECRET`) }
  return { run: (action: () => Promise<Response>) => withAdminActivity(req, action), logs }
}

test('staff audit identifies the actor separately from the account owner', () => {
  assert.deepEqual(adminActorMetadata(staff), { actor_id: 'staff-1', actor_name: 'Maria', actor_username: 'maria', actor_role: 'staff', owner_id: 'owner', effective_role: 'admin' })
})
test('secret redaction is recursive and preserves financial reference IDs and dates', () => {
  const cleaned = redactAuditMetadata({ pin_id: 'reference', nested: [{ password_hash: 'secret', security_pin: '1234', access_token: 'secret' }], when: new Date('2026-12-02T00:00:00Z') })
  assert.deepEqual(cleaned, { pin_id: 'reference', nested: [{ password_hash: '[REDACTED]', security_pin: '[REDACTED]', access_token: '[REDACTED]' }], when: '2026-12-02T00:00:00.000Z' })
})
test('Philippine date filters include midnight and exclude the next day', () => {
  const range = auditDateRange('2026-12-02', '2026-12-02')
  assert.equal(range.start.toISOString(), '2026-12-01T16:00:00.000Z')
  assert.equal(range.end.toISOString(), '2026-12-02T16:00:00.000Z')
  for (const day of ['2026-02-30', 'bad', '2026-13-01']) assert.throws(() => auditDateRange(day, day))
  assert.throws(() => auditDateRange('2026-12-03', '2026-12-02'))
})
test('CSV escapes quotes and prevents spreadsheet formulas', () => {
  assert.equal(auditCsvCell('=HYPERLINK("bad")'), `"'=HYPERLINK(""bad"")"`)
  assert.equal(auditCsvCell('Line "two"'), '"Line ""two"""')
})
test('mutation records durable intent before execution and a correlated result afterward', async () => {
  const h = activityHarness()
  await h.run(async () => {
    assert.equal(h.logs.length, 1)
    assert.equal(adminAuditContext.getStore()?.actor_id, 'staff-1')
    return Response.json({ ok: true })
  })
  assert.deepEqual(h.logs.map(log => log.activity_type), ['admin_request_started', 'admin_request_completed'])
  assert.equal(h.logs[0].metadata.audit_request_id, h.logs[1].metadata.audit_request_id)
  assert.equal(h.logs[1].user_id, 'staff-1')
  assert.equal(h.logs[1].metadata.path, '/api/admin/products')
  assert.ok(!JSON.stringify(h.logs).includes('SECRET'))
  assert.equal(adminAuditContext.getStore(), undefined)
})
test('failed intent logging prevents the mutation', async () => {
  const h = activityHarness(staff, 1)
  const result = await h.run(async () => { assert.fail('must not mutate'); return new Response() })
  assert.equal(result.status, 503)
})
test('failed HTTP responses and exceptions are not recorded as completed changes', async () => {
  const h = activityHarness()
  await h.run(async () => Response.json({}, { status: 403 }))
  assert.equal(h.logs[1].status, 'failed')
  const other = activityHarness()
  await assert.rejects(other.run(async () => { throw new Error('handler failed') }), /handler failed/)
  assert.equal(other.logs[1].activity_type, 'admin_request_failed')
})
test('outcome logging failure does not turn an already committed mutation into a retryable failure', async () => {
  const h = activityHarness(staff, 2)
  assert.equal((await h.run(async () => new Response(null, { status: 204 }))).status, 204)
  assert.equal(h.logs[0].activity_type, 'admin_request_started')
})
test('non-admin requests still reach the original authorization checks', async () => {
  const h = activityHarness(null)
  assert.equal((await h.run(async () => new Response(null, { status: 401 }))).status, 401)
  assert.equal(h.logs.length, 0)
})

test('delegated workflow requests are audited without opening direct mutation routes', async () => {
  const delegate={...owner,is_admin_delegate:true,actor_id:'maker',admin_access_role:'maker'}
  const workflow=activityHarness(delegate,0,'/api/admin/change-requests')
  assert.equal((await workflow.run(async()=>new Response(null,{status:201}))).status,201)
  assert.equal(workflow.logs[0].user_id,'maker')
  const direct=activityHarness(delegate)
  assert.equal((await direct.run(async()=>{assert.fail('Direct writes must stay blocked');return new Response()})).status,403)
  assert.equal(direct.logs.length,0)
})
test('every active admin mutation handler has the shared audit boundary', () => {
  function scan(dir: string) { for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const file = join(dir, entry.name)
    if (entry.isDirectory()) scan(file)
    else if (entry.name === 'route.ts') {
      const text = readFileSync(file, 'utf8'), source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)
      for (const node of source.statements) if (ts.isFunctionDeclaration(node) && node.name && ['POST','PUT','PATCH','DELETE'].includes(node.name.text) && node.modifiers?.some(m => m.kind === ts.SyntaxKind.ExportKeyword)) {
        if (file.replaceAll('\\', '/').endsWith('/resellers/register/route.ts')) { assert.match(text, /status: 403/); assert.doesNotMatch(text, /prisma\./); continue }
        assert.match(node.getText(source), /return withAdminActivity\(/, file + ':' + node.name.text)
      }
    }
  }}
  scan('src/app/api/admin')
})


test('concurrent requests keep actor context isolated', async () => {
  const first = activityHarness({ ...owner, id: 'admin-a', full_name: 'Admin A' })
  const second = activityHarness({ ...owner, id: 'admin-b', full_name: 'Admin B' })
  await Promise.all([
    first.run(async () => { await new Promise(resolve => setTimeout(resolve, 15)); assert.equal(adminAuditContext.getStore()?.actor_id, 'admin-a'); return new Response() }),
    second.run(async () => { await new Promise(resolve => setTimeout(resolve, 5)); assert.equal(adminAuditContext.getStore()?.actor_id, 'admin-b'); return new Response() }),
  ])
  assert.equal(first.logs[1].user_id, 'admin-a')
  assert.equal(second.logs[1].user_id, 'admin-b')
})

test('audit-log API enforces staff permission before reading security history', async () => {
  let reads = 0
  const { GET } = load('src/app/api/admin/audit-logs/route.ts', {
    '@/app/lib/auth': { getCurrentUser: async () => ({ ...staff, permissions: ['products:view'] }) },
    '@/app/lib/prisma': { default: { $queryRaw: async () => { reads++; return [] } } },
    '@/app/lib/adminAuditPolicy': { auditDateRange, redactAuditMetadata },
    'next/server': { NextResponse: { json: (data: unknown, init: ResponseInit) => Response.json(data, init) } },
  })
  assert.equal((await GET({ nextUrl: new URL('https://test/api/admin/audit-logs') })).status, 403)
  assert.equal(reads, 0)
})

test('audit-log API validates date range and caps page size', async () => {
  const queries: unknown[][] = []
  const { GET } = load('src/app/api/admin/audit-logs/route.ts', {
    '@/app/lib/auth': { getCurrentUser: async () => owner },
    '@/app/lib/prisma': { default: { $queryRaw: async (_sql: unknown, ...params: unknown[]) => { queries.push(params); return [] } } },
    '@/app/lib/adminAuditPolicy': { auditDateRange, redactAuditMetadata },
    'next/server': { NextResponse: { json: (data: unknown, init: ResponseInit) => Response.json(data, init) } },
  })
  assert.equal((await GET({ nextUrl: new URL('https://test/api/admin/audit-logs?from=bad') })).status, 400)
  assert.equal(queries.length, 0)
  const response = await GET({ nextUrl: new URL('https://test/api/admin/audit-logs?from=2026-12-02&to=2026-12-02&pageSize=999999&actor=maria&action=password&status=completed') })
  assert.equal(response.status, 200)
  assert.equal((await response.json()).meta.pageSize, 100)
  assert.ok(queries[0].includes('%maria%'))
  assert.ok(queries[0].includes('%password%'))
  assert.ok(queries[0].includes('completed'))
})


test('required audit writes preserve business request IDs alongside actor correlation', async () => {
  let saved: any
  const { createRequiredAuditLog } = load('src/app/lib/auditLog.ts', {
    '@/app/lib/prisma': { default: {} },
    './adminAuditContext': { adminAuditContext },
    './adminAuditPolicy': { redactAuditMetadata },
  })
  const context = { ...adminActorMetadata(staff), audit_request_id: 'audit-123', method: 'PATCH', path: '/api/pin-requests', ip_address: 'test-ip', device: 'Windows' }
  await adminAuditContext.run(context, async () => {
    await createRequiredAuditLog({ $executeRaw: async (_sql: unknown, ...params: unknown[]) => { saved = params.map(value => typeof value === 'string' && value.startsWith('{') ? JSON.parse(value) : null).find(value => value?.audit_request_id) } }, {
      activity_type: 'pin_request_approved', category: 'pin', description: 'Approved request.',
      metadata: { request_id: 'financial-request-456', pin_ids: ['pin-ref'], password_hash: 'DO-NOT-LOG' },
    })
  })
  assert.equal(saved.request_id, 'financial-request-456')
  assert.equal(saved.audit_request_id, 'audit-123')
  assert.equal(saved.actor_id, 'staff-1')
  assert.deepEqual(saved.pin_ids, ['pin-ref'])
  assert.equal(saved.password_hash, '[REDACTED]')
})
