import test from 'node:test'
import assert from 'node:assert/strict'
import {PGlite} from '@electric-sql/pglite'
import {referralReport,sponsorRewards} from '../src/app/lib/directReferralReport'

test('direct registrations include non-buyers and scope receipts and rewards to the signed-in sponsor',async()=>{
  const db=new PGlite()
  try{
    await db.exec(`
      CREATE TABLE users(id text,username text,full_name text);
      CREATE TABLE v3_referrals(user_id text,sponsor_id text,verified_at date);
      CREATE TABLE v3_memberships(user_id text,approved_tier text,verified_bottles int);
      CREATE TABLE v3_retail_receipts(member_id text,sponsor_id text,settled_at date,units int,affiliate int,sponsor_override int,payment_ref text);
      CREATE TABLE v3_member_balances(user_id text,verified_bottles int);
      CREATE TABLE v3_sale_submissions(payment_ref text,buyer_id text,outlet_id text,product_id text,approved boolean,price int,channel text);
      CREATE TABLE products(id text,name text);
      INSERT INTO products VALUES ('p','VICTORIA');
      INSERT INTO users VALUES ('shop','branch.sogod','Branch');
      INSERT INTO users VALUES ('1','ann','Anna'),('2','ben','Ben'),('3','cam','Cam');
      INSERT INTO v3_referrals VALUES ('1','a',current_date),('2','a',current_date),('3','b',current_date);
      INSERT INTO v3_memberships VALUES ('1','reseller',6),('2',null,0),('3',null,1);
      INSERT INTO v3_retail_receipts VALUES ('1','a',current_date,4,200,0,'private1'),('1','a',current_date,2,50,10,'private2'),('3','b',current_date,1,50,0,'private3');
      ALTER TABLE v3_retail_receipts ADD COLUMN outlet_id text DEFAULT 'shop', ADD COLUMN nationwide_pool int DEFAULT 0;
      UPDATE v3_retail_receipts SET nationwide_pool=10 WHERE sponsor_override=10;
      INSERT INTO v3_sale_submissions SELECT payment_ref,member_id,outlet_id,'p',true,249,'branch' FROM v3_retail_receipts;
    `)
    async function query(q:ReturnType<typeof referralReport>){
      return (await db.query<{report:{total:number;registered:number;bottles:number;earned:number;rows:{username:string;product:string;price:number;available:boolean;nationwide_pool:number;outlet:string}[]};earned:string;directs:number}>(q.text,q.values)).rows[0]
    }
    const {report}=await query(referralReport('a',1,'',''))
    assert.deepEqual(report.rows.map(r=>r.username),['ann','ben'])
    assert.deepEqual([report.registered,report.bottles,report.earned],[2,6,260])
    assert.equal((await query(referralReport('a',1,'BEN',''))).report.total,1)
    assert.equal((await query(referralReport('a',1,'','cam'))).report.total,0)
    const receipts=(await query(referralReport('a',1,'','ann'))).report
    assert.equal(receipts.total,2)
    assert.ok(!JSON.stringify(receipts).includes('private'))
    const wallet=async()=> (await query(referralReport('a',1,'','',true))).report
    assert.deepEqual(await wallet(),receipts)
    assert.ok(receipts.rows.every(r=>r.product==='VICTORIA'&&r.price===249&&r.outlet==='branch.sogod'&&!r.available))
    assert.equal(receipts.rows.reduce((n,r)=>n+r.nationwide_pool,0),10)
    await db.exec("INSERT INTO v3_member_balances VALUES ('a',5)")
    assert.ok((await wallet()).rows.every(r=>r.available))
    const totals=await query(sponsorRewards('a'))
    assert.deepEqual([totals.directs,totals.earned],[2,'260'])
  }finally{await db.close()}
})
