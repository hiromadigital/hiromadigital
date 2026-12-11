import { test } from 'node:test'
import assert from 'node:assert/strict'

test('welcome SMS includes the selected account credentials and distributor login', async () => {
  process.env.SEMAPHORE_API_KEY = 'mock-key'
  const { smsWelcomeDistributor, sendSMS } = await import('../src/app/lib/sms')
  for (const branch of [true, false]) {
    const text = smsWelcomeDistributor({ username: 'fixture.outlet', password: 'fixture-only-password', branch })
    assert.ok(text.includes(branch ? 'Branch' : 'Distributor'))
    assert.ok(text.includes('Username: fixture.outlet'))
    assert.ok(text.includes('Temporary password: fixture-only-password'))
    assert.ok(text.includes('https://distributor.hiromadigital.com/login/distributor'))
  }
  const original = globalThis.fetch
  try {
    for (const status of ['Queued', 'Pending', 'Sent', 'Failed', 'Refunded']) {
      globalThis.fetch = async () => new Response(JSON.stringify([{ message_id: 1, status }]), { status: 200 })
      assert.equal((await sendSMS('09170000000', 'mock message')).success, ['Queued', 'Pending', 'Sent'].includes(status))
    }
    globalThis.fetch = async () => new Response(JSON.stringify({ error: 'invalid request' }), { status: 200 })
    assert.equal((await sendSMS('09170000000', 'mock message')).success, false)
    globalThis.fetch = async () => { throw new Error('network unavailable') }
    assert.equal((await sendSMS('09170000000', 'mock message')).success, false)
  } finally { globalThis.fetch = original }
})
