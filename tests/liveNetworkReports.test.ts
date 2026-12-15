import test from 'node:test'
import assert from 'node:assert/strict'
import {PGlite} from '@electric-sql/pglite'
import {rewardQuery,type RewardReport} from '../src/app/lib/v3RewardReport'

test('Admin verified reports use Manila months and reconcile projected centavos',async()=>{
 const db=new PGlite()
 try{
  await db.exec(`
   create table users(id text,username text,status text default 'active',role text default 'reseller',login_disabled boolean default false);
   create table v3_memberships(user_id text,approved_tier text,approved_at timestamptz);
   create table v3_retail_receipts(settled_at timestamptz,payment_ref text,sponsor_id text,member_id text,outlet_id text,units int,affiliate int,sponsor_override int,nationwide_pool int);
   insert into users(id,username) select x,x from unnest(array['a','b','c','d','outlet','buyer']) x;
   insert into v3_memberships select id,'reseller','2024-11-15' from users where id in ('a','b','c','d');
   insert into v3_retail_receipts
    select '2024-11-30 16:00Z',id||'1',id,'buyer','outlet',5,250,0,0 from v3_memberships join users on user_id=id;
   insert into v3_retail_receipts values
    ('2024-12-05','A2','a','buyer','outlet',5,0,50,50),
    ('2024-12-05','B2','b','buyer','outlet',6,0,60,60),
    ('2024-12-05','C2','c','buyer','outlet',7,0,70,70),
    ('2024-12-05','D2','d','buyer','outlet',4,0,40,40),
    ('2024-12-31 16:00Z','JAN','d','buyer','outlet',2,0,20,20);
  `)
  async function report(pool:boolean,month='2024-12'){
   const q=rewardQuery(false,pool,month,1,true)
   return (await db.query<{report:RewardReport}>(q.text,q.values)).rows[0].report
  }
  const r=await report(true)
  assert.equal(r.pool,220)
  assert.equal(r.accumulated,240)
  assert.equal(r.qualified,3)
  assert.equal(r.shares,3)
  assert.deepEqual(r.members?.map(m=>[m.username,m.bottles,m.shares,m.centavos]),[['c',12,2,14667],['b',11,1,7333],['a',10,0,0],['d',9,0,0]])
  const override=await report(false)
  assert.deepEqual(r.monthly,override.monthly)
  assert.deepEqual(r.monthly,{sold:42,affiliate_units:20,override_units:22,pool_units:22,
    affiliate:1000,direct:220,pool:220,commissions:1220,reserved:1440})
  assert.equal(override.direct,220)
  assert.equal(override.affiliate,1000)
  assert.equal(override.count,8)
  const jan=await report(true,'2025-01')
  assert.equal(jan.monthly.sold,2)
  assert.equal(jan.monthly.reserved,40)
  assert.equal((await report(true,'2025-02')).monthly.reserved,0)
  assert.equal(jan.pool,20)
  assert.equal(jan.shares,0)
  assert.ok(jan.members?.every(m=>m.centavos===0))
 }finally{await db.close()}
})
