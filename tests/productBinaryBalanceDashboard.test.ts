import assert from 'node:assert/strict'
import test from 'node:test'
import { calculateProductBinaryBalance } from '../src/app/lib/productBinaryBalance'
import { readFileSync } from 'node:fs'

test('Product Matching Rewards balance follows the approved 2-left plus 2-right rule', () => {
  assert.deepEqual(calculateProductBinaryBalance(0, 0), {
    leftPu: 0, rightPu: 0, readyPairs: 0,
    leftNeeded: 2, rightNeeded: 2, focusSide: 'both',
  })
  assert.deepEqual(calculateProductBinaryBalance(6, 3), {
    leftPu: 6, rightPu: 3, readyPairs: 1,
    leftNeeded: 0, rightNeeded: 1, focusSide: 'right',
  })
})

test('negative or fractional input cannot create false carryover', () => {
  assert.deepEqual(calculateProductBinaryBalance(-5, 1.9), {
    leftPu: 0, rightPu: 1, readyPairs: 0,
    leftNeeded: 2, rightNeeded: 1, focusSide: 'left',
  })
})

test('reseller dashboard keeps rank and wallet information without binary navigation', () => {
  const dashboard = readFileSync('src/app/dashboard/reseller/page.tsx', 'utf8')
  const layout = readFileSync('src/app/dashboard/reseller/layout.tsx','utf8')
  assert.doesNotMatch(dashboard+layout, /dashboard\/reseller\/tree|Team Structure|Binary Status|View Package Binary/)
  assert.match(dashboard, /dashboard\/reseller\/genealogy/)
  assert.match(dashboard, /Earn \{puToNext\} more Personal PU/)
  assert.doesNotMatch(dashboard, /At 1 PU per bottle/)
  assert.match(dashboard, /label: 'Available Balance'/)
  assert.match(dashboard, /Available Wallet Balance/)
  assert.doesNotMatch(dashboard, /label: 'Total Points'/)
  const statsRoute = readFileSync('src/app/api/reseller/stats/route.ts', 'utf8')
  assert.match(statsRoute, /WITH RECURSIVE product_legs/)
  assert.match(statsRoute, /left_total_pu/)
  assert.match(statsRoute, /right_total_pu/)
})

test('retired tree redirects to affiliates and the legacy endpoint stays read-only', () => {
  const page = readFileSync('src/app/dashboard/reseller/tree/page.tsx', 'utf8')
  const route = readFileSync('src/app/api/reseller/tree/route.ts', 'utf8')
  assert.match(page, /redirect\('\/dashboard\/reseller\/genealogy'\)/)
  assert.doesNotMatch(page, /my_product_binary|selectedNode|profile_photo/)
  assert.match(route, /FROM product_binary_positions/)
  assert.match(route, /FROM product_binary_order_events/)
  assert.match(route, /getProfilePhotoDisplayUrl/)
  assert.match(route, /WITH RECURSIVE product_legs/)
  assert.match(route, /left_total_pu/)
  assert.match(route, /total_earned: selfCommissions\.points/)
  assert.doesNotMatch(route, /UPDATE product_binary_positions/)
  assert.doesNotMatch(route, /INSERT INTO product_binary_pair_events/)
  assert.match(route, /WITH RECURSIVE allowed/)
  assert.match(route, /outside your authorized downline/)
})
