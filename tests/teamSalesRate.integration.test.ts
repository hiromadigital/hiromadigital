import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { Client } from 'pg'
import { createUnilevelDatabase } from './fixtures/unilevelFixture'

const connection = process.env.UNILEVEL_INTEGRATION_DATABASE_URL
const migrations=['20261202120000_add_separate_admin_access','20261204090000_admin_change_approvals',
  '20261211120000_explicit_registration_pricing','20261211121000_correct_referral_manila_date','20261211130000_scope_registration_pricing_to_city',
  '20261211140000_align_branch_registration_customer_total','20261211150000_equivalent_registration_fulfillment',
  '20261212010000_branch_sale_funded_stock','20261213010000_registration_bonus_policy']

for (const branch of [false, true]) test((branch ? 'Branch' : 'City') + ' five-level Team Sales cutover',
  { skip: !connection, timeout: 90000 }, async () => {
    const db = await createUnilevelDatabase(connection!, true, migrations)
    const other = new Client({ connectionString: db.runtimeUrl })
    try {
      await other.connect()
      const x = await db.memberFixture(6, branch)
      await db.owner.query("UPDATE system_settings SET value='5' WHERE key='unilevel_levels'")
      for (const name of ['20261213020000_retire_recruitment_compensation','20261213030000_registration_scent_selection','20261213040000_single_bottle_starter','20261213050000_member_activation','20261213060000_city_load_wallet']) {
        await db.owner.query(readFileSync('prisma/migrations/'+name+'/migration.sql','utf8'))
      }
      await db.owner.query('SELECT configure_financial_runtime_role($1)', [new URL(db.runtimeUrl).username])
      const settle = async (id: string, client = db.runtime) =>
        (await client.query('SELECT process_unilevel_order($1) AS result', [id])).rows[0].result
      const totals = async (id: string) => (await db.runtime.query(`
        SELECT funded_amount::int funded,credited_amount::int credited,retained_amount::int retained
        FROM unilevel_order_settlements s JOIN product_binary_order_events e ON e.id=s.order_event_id
        WHERE e.order_id=$1`, [id])).rows[0]
      const balances = async () => (await db.runtime.query(`
        SELECT balance::float FROM wallets WHERE user_id=ANY($1::text[])
        ORDER BY array_position($1::text[],user_id)`, [x.members.slice(1)])).rows.map(r=>r.balance)

      // Leave one old City bottle for the first mixed-rate order.
      await x.stock(8)
      for(let i=1;i<=6;i++) await settle(await x.qualifySponsor(i))
      assert.deepEqual(await balances(), [0,0,0,0,0,0])
      const pending = await x.order(x.members[0],1)
      await db.owner.query(readFileSync('prisma/migrations/20261213070000_five_level_team_sales/migration.sql','utf8'))
      await db.owner.query('SELECT configure_financial_runtime_role($1)', [new URL(db.runtimeUrl).username])
      await assert.rejects(db.owner.query("UPDATE system_settings SET value='10' WHERE key='unilevel_levels'"), {code:'23514'})
      await assert.rejects(db.runtime.query('UPDATE unilevel_inventory_earmarks SET pesos_per_level=2'), {code:'42501'})
      await assert.rejects(db.runtime.query('UPDATE wallets SET balance=balance+2'), {code:'42501'})
      assert.equal(await settle(pending),'settled')
      assert.deepEqual(await totals(pending),{funded:5,credited:5,retained:0})
      await x.stock(30)
      const mixed = await x.order(x.members[0],2)
      assert.equal(await settle(mixed),'settled')
      const amount = branch ? 20 : 15
      assert.deepEqual(await totals(mixed),{funded:amount,credited:amount,retained:0})
      const sale = await x.order(x.members[0],1)
      assert.deepEqual((await Promise.all([settle(sale),settle(sale,other)])).sort(),['already_settled','settled'])
      assert.equal(await settle(sale),'already_settled')
      assert.deepEqual(await totals(sale),{funded:10,credited:10,retained:0})
      assert.deepEqual(await balances(),[...Array(5).fill(1+amount/5+2),0])
      await db.owner.query('UPDATE reseller_profiles SET is_active=false WHERE user_id=$1',[x.members[2]])
      const gap = await x.order(x.members[0],3)
      assert.equal(await settle(gap),'settled')
      assert.deepEqual(await totals(gap),{funded:30,credited:24,retained:6})
      const before = await balances()
      assert.equal(before[5],0)
      assert.equal(before[1],1+amount/5+2)
      const unpaid = await x.order(x.members[0],1,false)
      assert.notEqual(await settle(unpaid),'settled')
      assert.deepEqual(await balances(),before)
      assert.equal((await db.runtime.query('SELECT count(*)::int n FROM wallet_funding_reconciliation WHERE abs(unreconciled_balance)>0.01')).rows[0].n,0)
      await db.owner.query('UPDATE products SET cost_price=179 WHERE id=$1',[x.product])
      if (branch) {
        const short = await x.order(x.members[0],1)
        await assert.rejects(settle(short), /margin cannot fund/)
        assert.equal(await totals(short),undefined)
      } else {
        await assert.rejects(x.stock(1), /margin cannot fund/)
      }
      assert.deepEqual(await balances(),before)
    } finally {
      await other.end()
      await db.close()
    }
  })
