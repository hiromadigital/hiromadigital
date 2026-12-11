import test from 'node:test'
import assert from 'node:assert/strict'
import {
  allocateRegistrationLines,
  explicitRegistrationPricing,
} from '../src/app/lib/registrationPricing'
import {
  buildRegistrationPinSnapshot,
  parseRegistrationPinSnapshot,
  readIssuedRegistrationPinSnapshot,
  registrationPinSnapshotsMatch,
} from '../src/app/lib/registrationPinSnapshot'
import { calculatePackageEconomics } from '../src/app/lib/package-economics'

const product = {
  price: 249,
  reseller_price: 183,
  city_price: 163,
  branch_price: 150,
  cost_price: 110,
}
const input = {
  packageId: 'starter',
  packageName: 'Starter',
  configuredPinPrice: 660,
  directAllocation: 300,
  points: 400,
  acquisitionTier: 'city' as const,
  registration_customer_price: 2998,
  registration_product_value: 1730,
  products: [{ product_id: 'poseidon', quantity: 10, product }],
}

test('registration collects 2998, funds PIN 1268 and retains exactly 100 City gross profit without changing retail prices', () => {
  const s = buildRegistrationPinSnapshot(input)
  assert.equal(s.customerPayment, 2998)
  assert.equal(s.resellerValue, 1730)
  assert.equal(s.acquisitionCost, 1630)
  assert.equal(s.resellerValue - s.acquisitionCost, 100)
  assert.equal(s.pinAllocation, 1268)
  assert.equal(s.directAllocation, 300)
  assert.equal(s.binaryAllocation, 200)
  assert.equal(s.pinAllocation - s.directAllocation - s.binaryAllocation, 768)
  assert.equal(s.products[0].srp_snapshot, 249)
  assert.equal(s.products[0].reseller_price_snapshot, 183)
  assert.equal((product.reseller_price - product.city_price) * 10, 200)
  assert.deepEqual(calculatePackageEconomics(input.products, input), {
    customerPayment: 2998,
    resellerValue: 1730,
    pinAllocation: 1268,
  })
  assert.deepEqual(
    parseRegistrationPinSnapshot(JSON.parse(JSON.stringify(s))),
    s,
  )
})

test('issued registration keeps exact allocations after current package/product prices change', () => {
  const s = buildRegistrationPinSnapshot(input)
  const issued = readIssuedRegistrationPinSnapshot({
    package_id: s.packageId,
    pin_allocation_snapshot: s.pinAllocation,
    registration_package_name_snapshot: s.packageName,
    registration_customer_payment_snapshot: s.customerPayment,
    registration_reseller_value_snapshot: s.resellerValue,
    registration_acquisition_cost_snapshot: s.acquisitionCost,
    registration_acquisition_tier_snapshot: s.acquisitionTier,
    registration_direct_allocation_snapshot: s.directAllocation,
    registration_binary_allocation_snapshot: s.binaryAllocation,
    registration_points_snapshot: s.points,
    registration_product_line_count_snapshot: s.productLineCount,
    registration_units_snapshot: s.units,
    registration_product_snapshots: s.products,
  })
  assert.equal(registrationPinSnapshotsMatch(s, issued), true)
  const tampered = structuredClone(s)
  tampered.products[0].outlet_line_total_snapshot = 1830
  assert.throws(() => parseRegistrationPinSnapshot(tampered), /inconsistent/)
  assert.equal(registrationPinSnapshotsMatch(s, tampered), false)
})

test('legacy pricing stays unchanged; Branch uses its own acquisition cost', () => {
  const legacy = buildRegistrationPinSnapshot({
    ...input,
    registration_customer_price: null,
    registration_product_value: null,
    configuredPinPrice: 660,
  })
  assert.equal(legacy.customerPayment, 2490)
  assert.equal(legacy.resellerValue - legacy.acquisitionCost, 200)
  const branch = buildRegistrationPinSnapshot({
    ...input,
    acquisitionTier: 'branch',
  })
  assert.equal(branch.customerPayment, 2998)
  assert.equal(branch.resellerValue, 1830)
  assert.equal(branch.pinAllocation, 1168)
  assert.equal(branch.products[0].customer_line_total_snapshot, 2998)
  assert.equal(
    buildRegistrationPinSnapshot({ ...input, acquisitionTier: 'branch' })
      .resellerValue - 1500,
    330,
  )
})

test('mixed product allocations sum exactly in centavos and reject incomplete or unfunded configurations', () => {
  assert.equal(
    Math.round(
      allocateRegistrationLines(2998, [749, 1000, 122]).reduce(
        (a, b) => a + b,
        0,
      ) * 100,
    ),
    299800,
  )
  assert.throws(
    () => explicitRegistrationPricing({ registration_customer_price: 2998 }),
    /Both/,
  )
  assert.throws(
    () =>
      explicitRegistrationPricing({
        registration_customer_price: 100,
        registration_product_value: 101,
      }),
    /lower/,
  )
  assert.throws(
    () =>
      buildRegistrationPinSnapshot({
        ...input,
        registration_customer_price: null,
        registration_product_value: null,
        configuredPinPrice: 659,
      }),
    /must equal/,
  )
  assert.throws(
    () => buildRegistrationPinSnapshot({ ...input, directAllocation: 1200 }),
    /cannot fully fund/,
  )
  assert.throws(
    () =>
      buildRegistrationPinSnapshot({
        ...input,
        products: [
          { ...input.products[0], product: { ...product, city_price: 180 } },
        ],
      }),
    /cover/,
  )
})

test('company-owned Branch collects 2998 using HQ cost 100 and does not inherit City retention discount', () => {
  const s = buildRegistrationPinSnapshot({
    ...input,
    acquisitionTier: 'branch',
    products: [
      {
        ...input.products[0],
        product: { ...product, branch_price: 100, cost_price: 100 },
      },
    ],
  })
  assert.equal(s.customerPayment, 2998)
  assert.equal(s.resellerValue, 1830)
  assert.equal(s.pinAllocation, 1168)
  assert.equal(s.acquisitionCost, 1000)
  assert.equal(s.customerPayment - s.acquisitionCost, 1998)
  assert.equal(
    s.customerPayment -
      s.acquisitionCost -
      s.directAllocation -
      s.binaryAllocation,
    1498,
  )
  assert.equal(s.products[0].srp_snapshot, 249)
  assert.equal(s.products[0].reseller_price_snapshot, 183)
})

test('updated 170 City / 190 reseller prices preserve 100 registration margin and 20 repeat-order margin', () => {
  const updated = {
    ...input,
    registration_product_value: 1800,
    products: [{ ...input.products[0], product: { ...product, city_price: 170, reseller_price: 190, cost_price: 100, branch_price: 100 } }],
  }
  const city = buildRegistrationPinSnapshot(updated)
  assert.equal(city.pinAllocation, 1198)
  assert.equal(city.acquisitionCost, 1700)
  assert.equal(city.resellerValue - city.acquisitionCost, 100)
  const branch = buildRegistrationPinSnapshot({ ...updated, acquisitionTier: 'branch' })
  assert.equal(branch.customerPayment, 2998)
  assert.equal(branch.resellerValue, 1900)
  assert.equal(branch.pinAllocation, 1098)
  assert.equal(branch.customerPayment - branch.acquisitionCost, 1998)
  assert.equal(updated.products[0].product.reseller_price - updated.products[0].product.city_price, 20)
})
