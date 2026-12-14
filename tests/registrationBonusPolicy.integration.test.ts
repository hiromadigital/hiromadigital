import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { createUnilevelDatabase } from './fixtures/unilevelFixture'

const migrations = ['20261202120000_add_separate_admin_access','20261204090000_admin_change_approvals',
  '20261211120000_explicit_registration_pricing','20261211121000_correct_referral_manila_date',
  '20261211130000_scope_registration_pricing_to_city','20261211140000_align_branch_registration_customer_total',
  '20261211150000_equivalent_registration_fulfillment','20261212010000_branch_sale_funded_stock']
const migration = readFileSync('prisma/migrations/20261213010000_registration_bonus_policy/migration.sql', 'utf8')

test('registration bonus migration is atomic, owner-audited, immutable and preserves product settlement',
  { skip: !process.env.UNILEVEL_INTEGRATION_DATABASE_URL, timeout: 90000 }, async () => {
  const f = await createUnilevelDatabase(process.env.UNILEVEL_INTEGRATION_DATABASE_URL!, true, migrations)
  try {
    const before = (await f.owner.query("SELECT pg_get_functiondef('public.require_registration_binary_settlement()'::regprocedure) AS definition")).rows[0].definition
    await f.owner.query('BEGIN')
    await f.owner.query(migration.replace(/^BEGIN;\s*$/m, '').replace(/^COMMIT;\s*$/m, ''))
    await f.owner.query('ROLLBACK')
    assert.equal((await f.owner.query("SELECT to_regclass('public.registration_bonus_policies') IS NULL AS absent")).rows[0].absent, true)
    assert.equal((await f.owner.query("SELECT pg_get_functiondef('public.require_registration_binary_settlement()'::regprocedure) AS definition")).rows[0].definition, before)
    await f.owner.query(migration)
    await f.owner.query('SELECT public.configure_financial_runtime_role($1)', [new URL(f.runtimeUrl).username])
    const scenario = await f.memberFixture(2)
    const insert = `INSERT INTO registration_bonus_policies(direct_referral_enabled,package_binary_enabled,effective_at,created_by,reason)
      VALUES(false,false,date_trunc('milliseconds',transaction_timestamp())+interval '1 millisecond',$1,'Approved test registration policy') RETURNING id,effective_at`
    // A valid owner write without matching audit cannot commit.
    await f.owner.query('BEGIN')
    await f.owner.query(insert, [scenario.adminId])
    await assert.rejects(f.owner.query('COMMIT'), /audit evidence/)
    await f.owner.query('ROLLBACK')
    await assert.rejects(f.runtime.query(insert, [scenario.seller]), /Admin owner/)
    await assert.rejects(f.runtime.query(`INSERT INTO registration_bonus_policies(direct_referral_enabled,package_binary_enabled,effective_at,created_by,reason)
      VALUES(false,false,now()-interval '1 day',$1,'Backdated policy should fail')`, [scenario.adminId]), /prospective/)
    // Policy and audit must share one database connection/transaction.
    await f.runtime.query('BEGIN')
    const { rows: [saved] } = await f.runtime.query(insert, [scenario.adminId])
    await f.runtime.query(`INSERT INTO audit_logs(id,user_id,activity_type,category,description,status,metadata)
      VALUES($1,$2,'registration_bonus_policy_scheduled','commission','Owner policy audit','completed',$3::jsonb)`,
      [randomUUID(),scenario.adminId,JSON.stringify({policy_id:saved.id,direct_referral_enabled:false,package_binary_enabled:false,effective_at:saved.effective_at.toISOString()})])
    await f.runtime.query('COMMIT')
    await assert.rejects(f.runtime.query('UPDATE registration_bonus_policies SET direct_referral_enabled=true WHERE id=$1',[saved.id]))
    await assert.rejects(f.runtime.query('DELETE FROM registration_bonus_policies WHERE id=$1',[saved.id]))
    await assert.rejects(f.runtime.query('TRUNCATE registration_bonus_policies CASCADE'))
    const privilege = (await f.owner.query(`SELECT COALESCE((SELECT has_table_privilege(oid,'public.registration_bonus_policies','SELECT') FROM pg_roles WHERE rolname='anon'),false) AS anon,
      has_table_privilege($1,'public.registration_bonus_retentions','INSERT') AS retention_insert`, [new URL(f.runtimeUrl).username])).rows[0]
    assert.deepEqual(privilege,{anon:false,retention_insert:false})
    // OFF registration controls do not turn off genuine product qualification,
    // stock funding or independent Unilevel jobs.
    await scenario.stock(3)
    const sponsorPurchase = await scenario.order(scenario.members[1],1)
    assert.equal((await f.runtime.query('SELECT process_unilevel_order($1) AS status',[sponsorPurchase])).rows[0].status,'settled')
    const order = await scenario.order(scenario.members[0],1)
    assert.equal((await f.runtime.query('SELECT qualification_status FROM product_binary_settlement_jobs WHERE order_id=$1',[order])).rows[0].qualification_status,'qualified_paid_delivery')
    assert.equal((await f.runtime.query('SELECT process_unilevel_order($1) AS status',[order])).rows[0].status,'settled')
    assert.equal(Number((await f.runtime.query("SELECT sum(amount) AS amount FROM commissions WHERE user_id=$1 AND type='multilevel'",[scenario.members[1]])).rows[0].amount),1)
  } finally { await f.close() }
})
