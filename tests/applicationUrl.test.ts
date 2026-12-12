import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { resolveApplicationUrl, resolveResellerApplicationUrl } from '../src/app/lib/applicationUrl'

test('production prefers an explicitly configured exact HTTPS application origin', () => {
  assert.equal(resolveApplicationUrl({
    configuredUrl: 'https://hiroma.vercel.app',
    vercelProductionUrl: 'fallback.vercel.app',
    requestOrigin: 'https://attacker.example',
    production: true,
  }), 'https://hiroma.vercel.app')

  assert.equal(resolveApplicationUrl({
    vercelProductionUrl: 'hiroma.vercel.app',
    requestOrigin: 'https://attacker.example',
    production: true,
  }), 'https://hiroma.vercel.app')

  assert.throws(() => resolveApplicationUrl({
    requestOrigin: 'https://attacker.example',
    production: true,
  }), /required in production/)
})

test('unsafe Vercel production hostnames are rejected', () => {
  for (const vercelProductionUrl of [
    'http://hiroma.vercel.app',
    'user:password@hiroma.vercel.app',
    'hiroma.vercel.app/reset-password',
    'hiroma.vercel.app?next=evil',
  ]) {
    assert.throws(() => resolveApplicationUrl({
      vercelProductionUrl,
      requestOrigin: 'https://hiroma.vercel.app',
      production: true,
    }))
  }
})

test('unsafe production application URLs are rejected', () => {
  for (const configuredUrl of [
    'http://hiroma.vercel.app',
    'https://user:password@hiroma.vercel.app',
    'https://hiroma.vercel.app/reset-password',
    'https://hiroma.vercel.app?next=evil',
  ]) {
    assert.throws(() => resolveApplicationUrl({
      configuredUrl,
      requestOrigin: 'https://hiroma.vercel.app',
      production: true,
    }))
  }
})

test('local development may use localhost HTTP but not an arbitrary HTTP host', () => {
  assert.equal(resolveApplicationUrl({
    requestOrigin: 'http://localhost:3003',
    production: false,
  }), 'http://localhost:3003')
  assert.throws(() => resolveApplicationUrl({
    requestOrigin: 'http://attacker.example',
    production: false,
  }), /HTTPS/)
})

test('password reset resolves the trusted URL before creating a token', () => {
  const route = readFileSync('src/app/api/admin/resellers/[id]/password-reset/route.ts', 'utf8')
  const resolution = route.indexOf('resolveResellerApplicationUrl({')
  const token = route.indexOf('createPasswordResetToken()')
  assert.ok(resolution >= 0 && resolution < token)
  assert.doesNotMatch(route, /process\.env\.APP_URL \|\| req\.nextUrl\.origin/)
})

test('reseller recovery maps marketing and role aliases to the member portal without trusting request hosts', () => {
  for (const host of ['hiromadigital.com', 'www.hiromadigital.com', 'admin.hiromadigital.com', 'distributor.hiromadigital.com', 'app.hiromadigital.com', 'member.hiromadigital.com']) {
    assert.equal(resolveResellerApplicationUrl({ configuredUrl: `https://${host}`, requestOrigin: 'https://attacker.example', production: true }), 'https://portal.hiromadigital.com')
  }
  assert.equal(resolveResellerApplicationUrl({ vercelProductionUrl: 'hiroma.vercel.app', requestOrigin: 'https://attacker.example', production: true }), 'https://portal.hiromadigital.com')
  assert.equal(resolveResellerApplicationUrl({ requestOrigin: 'http://localhost:3005', production: false }), 'http://localhost:3005')
  assert.throws(() => resolveResellerApplicationUrl({ configuredUrl: 'https://hiromadigital.com@attacker.example/path', requestOrigin: 'https://portal.hiromadigital.com', production: true }))
})
