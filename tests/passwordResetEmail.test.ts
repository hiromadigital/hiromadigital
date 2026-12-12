import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import vm from 'node:vm'
import ts from 'typescript'
import * as applicationUrl from '../src/app/lib/applicationUrl'
import { PASSWORD_RESET_TTL_MS } from '../src/app/lib/passwordReset'

test('reset email targets the member portal and advertises the actual expiry for template and fallback delivery', async () => {
  const keys = ['APP_URL', 'RESEND_API_KEY', 'EMAIL_FROM', 'RESEND_PASSWORD_RESET_TEMPLATE_ID']
  const before = Object.fromEntries(keys.map(key => [key, process.env[key]]))
  try {
    process.env.APP_URL = 'https://hiromadigital.com'
    process.env.RESEND_API_KEY = 'fixture-only-key'
    process.env.EMAIL_FROM = 'fixture@example.test'
    for (const useTemplate of [true, false]) {
      process.env.RESEND_PASSWORD_RESET_TEMPLATE_ID = useTemplate ? 'fixture-template' : ''
      const messages: any[] = [], tokens: any[] = [], audits: any[] = []
      const tx = {
        $queryRaw: async () => [{ id: 'reseller' }],
        passwordResetToken: { deleteMany: async () => ({}), create: async (input: any) => { tokens.push(input.data); return { id: 'reset-record' } } },
      }
      const mocks: Record<string, unknown> = {
        'next/server': { NextResponse: { json: (data: unknown, init?: ResponseInit) => new Response(JSON.stringify(data), init) } },
        resend: { Resend: class { emails = { send: async (message: unknown) => { messages.push(message); return { error: null } } } } },
        '@/app/lib/auth': { getCurrentUser: async () => ({ id: 'admin', role: 'admin', full_name: 'Fixture Admin' }) },
        '@/app/lib/adminActivity': { withAdminActivity: async (_req: unknown, action: () => unknown) => action() },
        '@/app/lib/prisma': { default: { user: { findFirst: async () => ({ id: 'reseller', full_name: 'Fixture Member', email: 'fixture@example.test' }) }, $transaction: async (action: any) => action(tx) } },
        '@/app/lib/passwordReset': { createPasswordResetToken: () => ({ token: 'fixture-reset-token', tokenHash: 'fixture-hash' }), escapeEmailHtml: (s: string) => s, PASSWORD_RESET_TTL_MS },
        '@/app/lib/resellerSecurityPin': { verifyResellerSecurityPin: async () => ({}), isSensitiveResellerPinAccepted: () => true },
        '@/app/lib/auditLog': { createRequiredAuditLog: async (_db: unknown, data: unknown) => { audits.push(data) }, formatMemberId: () => 'fixture', getClientInfo: () => ({}) },
        '@/app/lib/applicationUrl': applicationUrl,
      }
      const output = ts.transpileModule(readFileSync('src/app/api/admin/resellers/[id]/password-reset/route.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
      const exports: any = {}, localRequire = createRequire(import.meta.url)
      vm.runInThisContext(`(function(exports,require){${output}\n})`)(exports, (name: string) => name in mocks ? mocks[name] : localRequire(name))
      const response = await exports.POST({ json: async () => ({ security_pin: 'fixture' }), nextUrl: { origin: 'https://attacker.example' } }, { params: Promise.resolve({ id: 'reseller' }) })
      assert.equal(response.status, 200)
      assert.equal(messages.length, 1)
      if (useTemplate) {
        assert.equal(messages[0].template.variables.RESET_URL, 'https://portal.hiromadigital.com/reset-password?token=fixture-reset-token')
        assert.equal(messages[0].template.variables.EXPIRY_HOURS, 0.5)
      } else {
        assert.match(messages[0].html, /https:\/\/portal.hiromadigital.com\/reset-password\?token=fixture-reset-token/)
        assert.match(messages[0].html, /30 minutes/)
      }
      assert.equal(tokens[0].token_hash, 'fixture-hash')
      assert.ok(tokens[0].expires_at.getTime() > Date.now() + 29 * 60 * 1000)
      assert.doesNotMatch(JSON.stringify(audits), /fixture-reset-token/)
    }
  } finally {
    for (const key of keys) if (before[key] === undefined) delete process.env[key]; else process.env[key] = before[key]
  }
})
