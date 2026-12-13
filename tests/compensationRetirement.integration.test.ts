import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { PrismaClient } from '@prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'
import { createUnilevelDatabase } from './fixtures/unilevelFixture'

const migrations=['20261202120000_add_separate_admin_access','20261204090000_admin_change_approvals',
  '20261211120000_explicit_registration_pricing','20261211121000_correct_referral_manila_date','20261211130000_scope_registration_pricing_to_city',
  '20261211140000_align_branch_registration_customer_total','20261211150000_equivalent_registration_fulfillment',
  '20261212010000_branch_sale_funded_stock','20261213010000_registration_bonus_policy']
test('retirement preserves history and stock, blocks recruitment upgrades, and matches one bottle per leg',
 {skip:!process.env.UNILEVEL_INTEGRATION_DATABASE_URL,timeout:90000},async()=>{
  const f=await createUnilevelDatabase(process.env.UNILEVEL_INTEGRATION_DATABASE_URL!,true,migrations)
  const previousPrisma=globalThis.prisma, previousUrl=process.env.DATABASE_URL
  const prisma=new PrismaClient({adapter:new PrismaPg({connectionString:f.runtimeUrl,max:4})})
  globalThis.prisma=prisma
  process.env.DATABASE_URL=f.runtimeUrl
  const {processDeliveredProductBinaryOrder}=await import('../src/app/lib/productBinary')
  try{
    const scenario=await f.memberFixture(2,false,false,true)
    const pkg=(await f.runtime.query('SELECT package_id FROM reseller_profiles WHERE user_id=$1',[scenario.members[0]])).rows[0].package_id
    const legacy=randomUUID()
    await f.owner.query('BEGIN; SET LOCAL session_replication_role=replica')
    await f.owner.query("INSERT INTO packages(id,name,price,direct_referral_bonus,pairing_bonus_value,point_php_value) VALUES($1,'Silver',1500,300,1200,10)",[legacy])
    await f.owner.query('COMMIT')
    await scenario.stock(5)
    await processDeliveredProductBinaryOrder(await scenario.order(scenario.members[2],1))
    const left=await scenario.order(scenario.members[0],1)
    await processDeliveredProductBinaryOrder(left)
    const positionBefore=(await f.runtime.query('SELECT left_carryover_pu,right_carryover_pu,lifetime_pairs FROM product_binary_positions WHERE user_id=$1',[scenario.members[2]])).rows[0]
    assert.equal(positionBefore.left_carryover_pu,1)
    assert.equal(positionBefore.lifetime_pairs,0)
    const walletsBefore=(await f.runtime.query('SELECT user_id,balance,total_earned FROM wallets ORDER BY user_id')).rows
    const packageBefore=(await f.runtime.query('SELECT id,name,price,direct_referral_bonus,pairing_bonus_value FROM packages ORDER BY id')).rows
    const sql=readFileSync('prisma/migrations/20261213020000_retire_recruitment_compensation/migration.sql','utf8')
    await f.owner.query('UPDATE products SET pu_value=2 WHERE id=$1',[scenario.product])
    await assert.rejects(f.owner.query(sql),/exactly 1 PU/)
    await f.owner.query('ROLLBACK')
    assert.equal((await f.owner.query("SELECT to_regclass('public.compensation_retirements') IS NULL absent")).rows[0].absent,true)
    await f.owner.query('UPDATE products SET pu_value=1 WHERE id=$1',[scenario.product])
    await f.owner.query('BEGIN')
    await f.owner.query(sql.replace(/^BEGIN;\s*$/m,'').replace(/^COMMIT;\s*$/m,''))
    await f.owner.query('ROLLBACK')
    assert.equal((await f.owner.query("SELECT to_regclass('public.compensation_retirements') IS NULL absent")).rows[0].absent,true)
    await f.owner.query(sql)
    await f.owner.query('SELECT configure_financial_runtime_role($1)',[new URL(f.runtimeUrl).username])
    assert.deepEqual((await f.runtime.query('SELECT user_id,balance,total_earned FROM wallets ORDER BY user_id')).rows,walletsBefore)
    assert.deepEqual((await f.runtime.query('SELECT id,name,price,direct_referral_bonus,pairing_bonus_value FROM packages ORDER BY id')).rows,packageBefore)
    assert.deepEqual((await f.runtime.query('SELECT left_carryover_pu,right_carryover_pu,lifetime_pairs FROM product_binary_positions WHERE user_id=$1',[scenario.members[2]])).rows[0],positionBefore)
    await assert.rejects(f.runtime.query("UPDATE system_settings SET value='2' WHERE key='product_binary_pu_per_leg'"),/fixed/)
    await assert.rejects(f.runtime.query("DELETE FROM system_settings WHERE key='product_binary_pu_per_leg'"),/fixed/)
    await assert.rejects(f.runtime.query('UPDATE compensation_retirements SET effective_at=now()'))
    await assert.rejects(f.runtime.query("INSERT INTO registration_bonus_policies(direct_referral_enabled,package_binary_enabled,effective_at,created_by,reason) VALUES(true,true,now()+interval '1 day',$1,'Attempted legacy reenable')",[scenario.adminId]),/permission denied/)
    await assert.rejects(f.owner.query("INSERT INTO registration_bonus_policies(direct_referral_enabled,package_binary_enabled,effective_at,created_by,reason) VALUES(true,true,now()+interval '1 day',$1,'Attempted legacy reenable')",[scenario.adminId]),/retired/)
    await assert.rejects(f.runtime.query("INSERT INTO pins(id,pin_code,package_id,city_dist_id,generated_by,pin_type,status) VALUES($1,$1,$2,$3,$4,'upgrade','unused')",[randomUUID(),pkg,scenario.seller,scenario.adminId]),/retired/)
    await assert.rejects(f.runtime.query("INSERT INTO pins(id,pin_code,package_id,city_dist_id,generated_by,pin_type,status) VALUES($1,$1,$2,$3,$4,'registration','unused')",[randomUUID(),legacy,scenario.seller,scenario.adminId]),/retired/)
    await assert.rejects(f.runtime.query('UPDATE packages SET direct_referral_bonus=500 WHERE id=$1',[pkg]),/retired/)
    await assert.rejects(f.runtime.query('UPDATE products SET pu_value=2 WHERE id=$1',[scenario.product]),/exactly 1 PU/)
    const right=await scenario.order(scenario.members[1],1)
    assert.equal((await processDeliveredProductBinaryOrder(right)).processed,true)
    assert.equal((await processDeliveredProductBinaryOrder(right)).reason,'already_processed')
    const position=(await f.runtime.query('SELECT left_carryover_pu,right_carryover_pu,lifetime_pairs FROM product_binary_positions WHERE user_id=$1',[scenario.members[2]])).rows[0]
    assert.deepEqual(position,{left_carryover_pu:0,right_carryover_pu:0,lifetime_pairs:1})
    const pair=(await f.runtime.query('SELECT completed_pairs,opening_left_pu,source_pu,source_leg FROM product_binary_pair_events WHERE recipient_user_id=$1 ORDER BY created_at DESC LIMIT 1',[scenario.members[2]])).rows[0]
    assert.equal(pair.completed_pairs,1)
    assert.equal(pair.opening_left_pu,1)
    assert.equal(pair.source_pu,1)
    assert.equal(pair.source_leg,'right')
    assert.equal((await f.runtime.query("SELECT count(*)::int n FROM commissions WHERE type IN ('direct_referral','binary_pairing')")).rows[0].n,0)
  }finally{
    await prisma.$disconnect()
    globalThis.prisma=previousPrisma
    if(previousUrl===undefined)delete process.env.DATABASE_URL;else process.env.DATABASE_URL=previousUrl
    await f.close()
  }
})
