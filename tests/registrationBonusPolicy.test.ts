import test from 'node:test'
import assert from 'node:assert/strict'
import { validateRegistrationBonusPolicy } from '../src/app/lib/registrationBonusPolicy'

const now = Date.parse('2026-12-13T00:00:00Z')
const valid = { direct_referral_enabled: false, package_binary_enabled: false, apply_to_unused_pins: true,
  effective_at: '2026-12-13T00:05:00Z', reason: 'Approved product-only registration', expected_latest_id: null }
test('registration policy requires explicit flags, prospective time and unused-PIN acknowledgment', () => {
  const result = validateRegistrationBonusPolicy(valid, now)
  assert.equal(result.direct_referral_enabled, false)
  assert.equal(result.package_binary_enabled, false)
  for (const bad of [{ direct_referral_enabled: 'false' }, { package_binary_enabled: 0 }, { apply_to_unused_pins: false },
    { expected_latest_id: undefined }, { reason: 'short' }, { effective_at: '2026-12-12T23:59:00Z' },
    { effective_at: '2027-12-13T00:00:00Z' }, { effective_at: '' }]) {
    assert.throws(() => validateRegistrationBonusPolicy({ ...valid, ...bad }, now))
  }
})
test('registration controls are independent and re-enablement creates a prospective policy', () => {
  for (const direct of [false, true]) for (const binary of [false, true]) {
    const result = validateRegistrationBonusPolicy({ ...valid, direct_referral_enabled: direct, package_binary_enabled: binary }, now)
    assert.equal(result.direct_referral_enabled, direct)
    assert.equal(result.package_binary_enabled, binary)
  }
})
