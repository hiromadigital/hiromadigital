import test from 'node:test'
import assert from 'node:assert/strict'
import { memberPasskeyRequest, isPasskeyEligible, normalizeDeviceName } from '../src/app/lib/passkeyPolicy'

const reseller = { role: 'reseller', status: 'active', login_disabled: false }

test('passkeys are available to active member, distributor, and admin owners', () => {
  assert.equal(isPasskeyEligible(reseller), true)
  assert.equal(isPasskeyEligible({ ...reseller, role: 'admin' }), true)
  assert.equal(isPasskeyEligible({ ...reseller, role: 'regional' }), true)
  assert.equal(isPasskeyEligible({ ...reseller, role: 'provincial' }), true)
  assert.equal(isPasskeyEligible({ ...reseller, role: 'city' }), true)
  assert.equal(isPasskeyEligible({ ...reseller, status: 'suspended' }), false)
  assert.equal(isPasskeyEligible({ ...reseller, login_disabled: true }), false)
})

test('device names are normalized and bounded', () => {
  assert.equal(normalizeDeviceName('  My   iPhone  '), 'My iPhone')
  assert.equal(normalizeDeviceName('x'), null)
  assert.equal(normalizeDeviceName('x'.repeat(61)), null)
  assert.equal(normalizeDeviceName(null), null)
})

test('loyalty sessions can manage passkeys only on the designated endpoints and methods',()=>{
  for(const step of ['options','verify']){
    assert.ok(memberPasskeyRequest('/api/auth/passkey/register/'+step,'POST'))
    assert.ok(!memberPasskeyRequest('/api/auth/passkey/register/'+step,'GET'))
  }
  assert.ok(memberPasskeyRequest('/api/reseller/passkeys','GET'))
  assert.ok(memberPasskeyRequest('/api/reseller/passkeys','DELETE'))
  assert.ok(!memberPasskeyRequest('/api/reseller/passkeys','POST'))
  assert.ok(!memberPasskeyRequest('/api/reseller/payouts','GET'))
  assert.ok(!memberPasskeyRequest('/api/auth/passkey/register/verify/extra','POST'))
})
