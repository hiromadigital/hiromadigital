import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {Client} from 'pg'
import {rewardQuery} from '../src/app/lib/v3RewardReport'

test('Admin monthly report uses bound filters and isolates legacy and V3 sources',()=>{
  const preview=rewardQuery(true,true,'2026-12',2)
  assert.deepEqual(preview.values,['2026-12-01',20])
  assert.match(preview.text,/v3_pool_awards/)
  assert.match(preview.text,/NOT reversed/)
  assert.match(preview.text,/Asia\/Manila/)
  const credits=rewardQuery(false,false,'2026-12',1)
  assert.match(credits.text,/v3_reward_credits/)
  assert.doesNotMatch(credits.text,/v3_preview|product_binary|unilevel/)
})

test('V3 reports reconcile funded credits after replay and failed settlement',{skip:!process.env.V3_REWARD_TEST_URL},async()=>{
  const url=new URL(process.env.V3_REWARD_TEST_URL!)
  assert.equal(url.host,'127.0.0.1:55439')
  assert.equal(url.pathname,'/hiroma_v3_stage')
  assert.equal(url.search,'')
  const client=new Client({connectionString:url.href})
  await client.connect()
  try{
    const read=(file:string)=>readFileSync('prisma/v3-release-candidate/'+file,'utf8')
    await client.query(read('rewards-readonly.sql').replace(/COMMIT;\s*$/,''))
    await client.query("SET LOCAL ROLE hiroma_app_runtime")
    const before=await client.query('SELECT earned,pending,available FROM v3_member_balances')
    assert.ok(before.rowCount && before.rows.every(b=>b.earned==='0'&&b.pending==='0'&&b.available==='0'))
    assert.equal((await client.query("SELECT has_table_privilege(current_user,'v3_reward_credits','INSERT') writable")).rows[0].writable,false)
    await client.query('RESET ROLE')
    await client.query(read('pos-phase1.sql').replace('BEGIN;','').replace(/COMMIT;\s*$/,''))
    await client.query(read('test-pos-phase1.sql').replace(/ROLLBACK;\s*$/,''))
    await client.query('SET LOCAL ROLE hiroma_app_runtime')
    assert.equal((await client.query("SELECT count(*) FROM v3_member_balances WHERE earned=280 AND available=280 AND pending=0")).rows[0].count,'1')
    assert.equal((await client.query("SELECT count(amount) FROM v3_reward_credits WHERE bucket='pool'")).rows[0].count,'0')
    await client.query('RESET ROLE')
    const month=(await client.query("select to_char(settled_at at time zone 'Asia/Manila','YYYY-MM') m from v3_bottle_orders limit 1")).rows[0].m
    for(const pool of [false,true]){
      const q=rewardQuery(false,pool,month,1)
      const {report}=(await client.query(q.text,q.values)).rows[0]
      assert.equal(report.pool,30)
      assert.equal(report.affiliate,pool?0:250)
      assert.equal(report.direct,30)
      assert.equal(report.bottles,pool?3:8)
      assert.equal(report.entries.length,pool?3:4)
    }
  }finally{await client.query('ROLLBACK');await client.end()}
})
