import test from 'node:test'
import assert from 'node:assert/strict'
import { parseApplicant } from '../src/app/lib/v3JoinRules'

const input = {
  first: 'Rito', middle: 'Santos', last: 'Cruz', birthday: '1995-03-14',
  birthplace: 'Test City', documentType:'Postal ID', document: 'AB1234', mobile: '+63 900 000 0012',
  email: 'Demo@Example.test', password: 'Example-test-123', confirm: 'Example-test-123',
}

test('free registration normalizes identity and ignores supplied privileges', () => {
  const applicant = parseApplicant({...input, sponsor: 'override', role: 'ADMIN', bottles: 5})
  assert.equal(applicant.base, 'ritosc')
  assert.equal(applicant.email, 'demo@example.test')
  assert.equal(applicant.mobile, '09000000012')
  for (const key of ['role', 'sponsor', 'bottles']) assert.ok(!(key in applicant))
})

test('reject invalid details before requesting a code', () => {
  for (const change of [{confirm: 'different'}, {mobile: '123'}, {birthday: '2001-02-29'},
    {document: 'TEST-AB1234'}, {documentType:'other'}, {email: 'invalid'}, {password: 'short', confirm: 'short'}]) {
    assert.throws(() => parseApplicant({...input, ...change}))
  }
})
