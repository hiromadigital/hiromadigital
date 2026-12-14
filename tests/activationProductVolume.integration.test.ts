import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { PrismaClient } from '@prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'
import { createUnilevelDatabase } from './fixtures/unilevelFixture'

const connection = process.env.UNILEVEL_INTEGRATION_DATABASE_URL
const migrations=['20261202120000_add_separate_admin_access','20261204090000_admin_change_approvals',
  '20261211120000_explicit_registration_pricing','20261211121000_correct_referral_manila_date','20261211130000_scope_registration_pricing_to_city',
  '20261211140000_align_branch_registration_customer_total','20261211150000_equivalent_registration_fulfillment',
  '20261212010000_branch_sale_funded_stock','20261213010000_registration_bonus_policy']


test('pending placements pass volume upward without banking PU, even across delayed matching', {skip:!connection}, async () => {
  const db = await createUnilevelDatabase(connection!,true,migrations)
  const previous = globalThis.prisma
  const oldUrl = process.env.DATABASE_URL
  const prisma = new PrismaClient({adapter:new PrismaPg({connectionString:db.runtimeUrl})})
  try {
    process.env.DATABASE_URL = db.runtimeUrl
    globalThis.prisma = prisma
    const {processDeliveredProductBinaryOrder: match} = await import('../src/app/lib/productBinary')
    const x = await db.memberFixture(3,true,false,true,true)
    const pendingTeam = await db.memberFixture(5,true,false,true)
    await db.owner.query("UPDATE packages SET name='Historical' WHERE id=(SELECT package_id FROM reseller_profiles WHERE user_id=$1)",[pendingTeam.members[0]])
    const [left,right,middle,top] = x.members
    for (const name of ['20261213020000_retire_recruitment_compensation','20261213030000_registration_scent_selection','20261213040000_single_bottle_starter','20261213050000_member_activation','20261213060000_city_load_wallet','20261213070000_five_level_team_sales','20261213080000_single_identity_active_sponsors','20261213090000_activation_before_product_volume']) {
      await db.owner.query(readFileSync('prisma/migrations/'+name+'/migration.sql','utf8'))
    }
    await db.owner.query('SELECT configure_financial_runtime_role($1)',[new URL(db.runtimeUrl).username])
    await db.owner.query('UPDATE products SET reseller_price=199,city_price=179 WHERE id=$1',[x.product])
    await db.owner.query('INSERT INTO member_activation(user_id,pin_id,bottles) SELECT user_id,pin_id,9 FROM reseller_profiles WHERE user_id=$1',[middle])
    await db.owner.query('INSERT INTO member_activation(user_id,pin_id) SELECT user_id,pin_id FROM reseller_profiles WHERE user_id=ANY($1::text[])',[pendingTeam.members])
    await pendingTeam.stock(20)
    const pendingSale = await pendingTeam.order(pendingTeam.members[0],1,true,pendingTeam.seller,249)
    assert.equal((await match(pendingSale)).processed,true)
    const result = await db.owner.query(`
      SELECT s.credited_amount::int credited, s.retained_amount::int retained,
        (SELECT count(*)::int FROM product_binary_pair_events WHERE order_event_id=e.id) pairs,
        (SELECT count(*)::int FROM product_binary_pu_lots WHERE order_event_id=e.id) lots
      FROM unilevel_order_settlements s JOIN product_binary_order_events e ON e.id=s.order_event_id
      WHERE e.order_id=$1`,[pendingSale])
    assert.deepEqual(result.rows[0],{credited:0,retained:10,pairs:0,lots:0})
    await x.stock(30)
    const sale = (id:string,price=199) => x.order(id,1,true,x.seller,price)
    const recipients = async (id:string) => (await db.runtime.query(`
      SELECT recipient_user_id FROM product_binary_pair_events p JOIN product_binary_order_events e ON e.id=p.order_event_id
      WHERE e.order_id=$1 ORDER BY recipient_user_id`,[id])).rows.map(r=>r.recipient_user_id)
    const first = await sale(left)
    assert.equal((await match(first)).processed,true)
    assert.deepEqual(await recipients(first),[top])
    const delayed = await sale(right)
    const tenth = await sale(middle,249)
    assert.ok((await db.owner.query('SELECT activated_at FROM member_activation WHERE user_id=$1',[middle])).rows[0].activated_at)
    assert.equal((await match(delayed)).processed,true)
    assert.deepEqual(await recipients(delayed),[top])
    assert.equal((await match(delayed)).reason,'already_processed')
    assert.equal((await match(tenth)).processed,true)
    assert.equal((await db.owner.query('SELECT coalesce(total_pu,0) pu FROM reseller_profiles WHERE user_id=$1',[middle])).rows[0].pu,0)
    assert.equal((await db.owner.query('SELECT count(*)::int n FROM product_binary_pu_lots WHERE recipient_user_id=$1',[middle])).rows[0].n,0)
    await assert.rejects(db.owner.query(`
      INSERT INTO product_binary_pu_lots(recipient_user_id,order_event_id,leg,original_pu,remaining_pu,earned_at,expires_at)
      SELECT $1,e.id,'left',1,1,now(),now()+interval '1 month' FROM product_binary_order_events e WHERE e.order_id=$2`,
      [middle,delayed]),/requires activation/)
    await match(await sale(middle))
    assert.equal((await db.owner.query('SELECT total_pu FROM reseller_profiles WHERE user_id=$1',[middle])).rows[0].total_pu,1)
    const after = await sale(left)
    await match(after)
    assert.deepEqual(await recipients(after),[top,middle].sort())
    await match(await sale(right))
    const pairs = await db.owner.query('SELECT sum(payable_pairs)::int payable FROM product_binary_pair_events WHERE recipient_user_id=$1',[middle])
    assert.equal(pairs.rows[0].payable,1)
  } finally {
    globalThis.prisma = previous
    if (oldUrl === undefined) delete process.env.DATABASE_URL
    else process.env.DATABASE_URL = oldUrl
    await prisma.$disconnect()
    await db.close()
  }
})
