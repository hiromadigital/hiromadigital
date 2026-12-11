import test from 'node:test'
import assert from 'node:assert/strict'
import { buildRegistrationPinSnapshot, registrationPinSnapshotsMatch } from '../src/app/lib/registrationPinSnapshot'
import { resolveRegistrationFulfillment } from '../src/app/lib/registrationFulfillment'
import { readRegistrationFulfillment } from '../src/app/lib/registrationFulfillmentCatalog'

const product = { price: 249, reseller_price: 190, city_price: 170, branch_price: 100, cost_price: 100 }
for (const tier of ['city', 'branch'] as const) {
  const issued = buildRegistrationPinSnapshot({ packageId: 'starter', packageName: 'Starter', configuredPinPrice: 660,
    registration_customer_price: 2998, registration_product_value: 1800, directAllocation: 300, points: 400,
    acquisitionTier: tier, products: [{ product_id: 'old', quantity: 10, product }] })
  const assorted = Array.from({ length: 10 }, (_, i) => ({ product_id: `new-${i}`, quantity: 1, product }))
  test(`${tier}: equivalent assortment preserves paid economics and original evidence`, () => {
    const before = structuredClone(issued)
    const result = resolveRegistrationFulfillment(issued, assorted)
    assert.equal(result.products.length, 10)
    assert.equal(result.units, 10)
    for (const field of ['customerPayment', 'resellerValue', 'acquisitionCost', 'pinAllocation', 'directAllocation', 'binaryAllocation', 'points'] as const) assert.equal(result[field], issued[field])
    assert.deepEqual(issued, before)
    assert.equal(registrationPinSnapshotsMatch(issued, result), false)
  })
  test(`${tier}: changed quantity, cost or retail value requires pricing review`, () => {
    assert.throws(() => resolveRegistrationFulfillment(issued, assorted.slice(1)), /Admin pricing review/)
    for (const field of ['price', 'reseller_price', tier === 'city' ? 'city_price' : 'branch_price']) {
      const changed = structuredClone(assorted)
      changed[0].product[field as keyof typeof product]++
      assert.throws(() => resolveRegistrationFulfillment(issued, changed), /Admin pricing review/)
    }
  })
  test(`${tier}: catalog price edits alone never reprice the original bundle`, () => {
    assert.equal(resolveRegistrationFulfillment(issued, [{ product_id: 'old', quantity: 10, product: { ...product, price: 999 } }]), issued)
  })
  test(`${tier}: an existing POS intake never adopts the edited package`, async () => {
    const db = {
      posRegistrationIntake: { findFirst: async () => ({ id: 'paid-intake' }) },
      package: { findUniqueOrThrow: async () => { throw new Error('POS must not read a replacement bundle') } },
    } as unknown as Parameters<typeof readRegistrationFulfillment>[0]
    const result = await readRegistrationFulfillment(db, 'pin', issued)
    assert.equal(result.snapshot, issued)
    assert.equal(result.products, null)
  })
}
