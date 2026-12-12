import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createUnilevelDatabase } from './fixtures/unilevelFixture'
import { Client } from 'pg'

const connection = process.env.UNILEVEL_INTEGRATION_DATABASE_URL
const migration = readFileSync('prisma/migrations/20261212010000_branch_sale_funded_stock/migration.sql', 'utf8')

test('Branch custody and paid-sale funding stay separate and atomic', { skip: !connection, timeout: 120000 }, async t => {
  const fixture = await createUnilevelDatabase(connection!)
  try {
    const role = new URL(fixture.runtimeUrl).username
    const legacy = await fixture.memberFixture(5, true)
    // A real paid Admin sale provides the reserve required by the old receipt rule.
    await legacy.order(legacy.members[0], 20, true, legacy.adminId)
    await legacy.stock(4)
    await fixture.owner.query('BEGIN')
    await fixture.owner.query(migration)
    await fixture.owner.query('ROLLBACK')
    assert.equal((await fixture.owner.query("SELECT count(*)::int n FROM pg_trigger WHERE tgname='inventory_transfers_earmark_product_binary_branch'")).rows[0].n, 1)
    await fixture.owner.query(migration)
    await fixture.owner.query('SELECT configure_financial_runtime_role($1)', [role])
    const settle = async (order: string) => (await fixture.runtime.query('SELECT process_unilevel_order($1) result', [order])).rows[0].result
    const funding = async (order: string) => (await fixture.runtime.query('SELECT units,binary_amount::float binary,unilevel_amount::float unilevel FROM branch_product_sale_funding WHERE order_id=$1', [order])).rows

    await t.test('new Branch receipt needs no reserve and creates no financial credits', async () => {
      const f = await fixture.memberFixture(5, true)
      const before = (await fixture.runtime.query('SELECT count(*)::int n FROM product_binary_funding_lots')).rows[0].n
      const transfer = await f.stock(110)
      assert.equal((await fixture.runtime.query('SELECT status FROM inventory_transfers WHERE id=$1', [transfer])).rows[0].status, 'received_full')
      assert.equal((await fixture.runtime.query('SELECT count(*)::int n FROM product_binary_inventory_reserves WHERE distributor_id=$1', [f.seller])).rows[0].n, 0)
      assert.equal((await fixture.runtime.query('SELECT count(*)::int n FROM product_binary_funding_lots')).rows[0].n, before)
      const sale = await f.order(f.members[0], 10)
      await fixture.owner.query("UPDATE system_settings SET value='1' WHERE key='unilevel_levels'")
      assert.equal(await settle(sale), 'settled')
      assert.deepEqual(await funding(sale), [{ units: 10, binary: 50, unilevel: 50 }])
      const lot = (await fixture.runtime.query('SELECT original_amount::float amount,snapshot_source FROM product_binary_funding_lots WHERE order_id=$1', [sale])).rows[0]
      assert.deepEqual(lot, { amount: 50, snapshot_source: 'paid-delivered-branch-order' })
      assert.equal(await settle(sale), 'already_settled')
      assert.equal((await funding(sale)).length, 1)
      await assert.rejects(fixture.runtime.query('DELETE FROM branch_product_sale_funding WHERE order_id=$1', [sale]))
      await assert.rejects(fixture.runtime.query('SELECT fund_branch_product_sale(order_event_id,1) FROM branch_product_sale_funding WHERE order_id=$1', [sale]), /permission denied/)
      await assert.rejects(fixture.runtime.query("UPDATE orders SET payment_status='refunded' WHERE id=$1", [sale]), /cannot return to unpaid/)
      await fixture.owner.query("UPDATE system_settings SET value='5' WHERE key='unilevel_levels'")
    })

    await t.test('legacy funded Branch stock is consumed first without funding twice', async () => {
      await legacy.stock(10) // new unreserved receipt after cutover
      const sale = await legacy.order(legacy.members[0], 6)
      assert.equal(await settle(sale), 'settled')
      assert.deepEqual(await funding(sale), [{ units: 2, binary: 10, unilevel: 10 }])
      assert.equal((await fixture.runtime.query('SELECT sum(t.units)::int n FROM product_binary_inventory_reserve_transfers t JOIN product_binary_order_events e ON e.id=t.order_event_id WHERE e.order_id=$1', [sale])).rows[0].n, 4)
      assert.equal((await fixture.runtime.query('SELECT funded_amount::float amount FROM unilevel_order_funding f JOIN product_binary_order_events e ON e.id=f.order_event_id WHERE e.order_id=$1', [sale])).rows[0].amount, 30)
    })

    await t.test('unpaid delivery and insufficient margin never create reserve or credits', async () => {
      const f = await fixture.memberFixture(1, true)
      await f.stock(5)
      const unpaid = await f.order(f.members[0], 2, false)
      assert.equal(await settle(unpaid), 'not_eligible')
      assert.deepEqual(await funding(unpaid), [])
      await fixture.owner.query('UPDATE products SET cost_price=180 WHERE id=$1', [f.product])
      const lowMargin = await f.order(f.members[0], 2)
      await assert.rejects(settle(lowMargin), /margin cannot fund/)
      assert.deepEqual(await funding(lowMargin), [])
      assert.equal((await fixture.runtime.query('SELECT count(*)::int n FROM product_binary_order_events WHERE order_id=$1', [lowMargin])).rows[0].n, 0)
      assert.equal((await fixture.runtime.query('SELECT count(*)::int n FROM product_binary_funding_lots WHERE order_id=$1', [lowMargin])).rows[0].n, 0)
    })

    await t.test('independent City distributors still need genuine upstream funded stock', async () => {
      const city = await fixture.memberFixture(1, false)
      const unfunded = await city.order(city.members[0], 2)
      await assert.rejects(settle(unfunded), /waiting for reserve funding/)
      assert.deepEqual(await funding(unfunded), [])
      await city.stock(5)
      assert.equal(await settle(unfunded), 'settled')
      assert.deepEqual(await funding(unfunded), [])
    })
    await t.test('concurrent settlement attempts allocate the same paid Branch sale once', async () => {
      const f = await fixture.memberFixture(2, true)
      await f.stock(3)
      const sale = await f.order(f.members[0], 2)
      const second = new Client({ connectionString: fixture.runtimeUrl })
      await second.connect()
      try {
        const results = await Promise.all([settle(sale), second.query('SELECT process_unilevel_order($1) result', [sale]).then(r => r.rows[0].result)])
        assert.deepEqual(results.sort(), ['already_settled', 'settled'])
        assert.deepEqual(await funding(sale), [{ units: 2, binary: 10, unilevel: 4 }])
        assert.equal((await fixture.runtime.query('SELECT count(*)::int n FROM product_binary_funding_lots WHERE order_id=$1', [sale])).rows[0].n, 1)
      } finally { await second.end() }
    })
  } finally { await fixture.close() }
})
