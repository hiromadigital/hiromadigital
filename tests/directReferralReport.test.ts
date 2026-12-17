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
      INSERT INTO users VALUES ('1','ann','Anna'),('2','ben','Ben'),('3','cam','Cam');
      INSERT INTO v3_referrals VALUES ('1','a',current_date),('2','a',current_date),('3','b',current_date);
      INSERT INTO v3_memberships VALUES ('1','reseller',6),('2',null,0),('3',null,1);
      INSERT INTO v3_retail_receipts VALUES ('1','a',current_date,4,200,0,'private1'),('1','a',current_date,2,50,10,'private2'),('3','b',current_date,1,50,0,'private3');
    `)
    async function query(q:ReturnType<typeof referralReport>){
      return (await db.query<{report:{total:number;registered:number;bottles:number;earned:number;rows:{username:string}[]};earned:string;directs:number}>(q.text,q.values)).rows[0]
    }
    const {report}=await query(referralReport('a',1,'',''))
    assert.deepEqual(report.rows.map(r=>r.username),['ann','ben'])
    assert.deepEqual([report.registered,report.bottles,report.earned],[2,6,260])
    assert.equal((await query(referralReport('a',1,'BEN',''))).report.total,1)
    assert.equal((await query(referralReport('a',1,'','cam'))).report.total,0)
    const receipts=(await query(referralReport('a',1,'','ann'))).report
    assert.equal(receipts.total,2)
    assert.ok(!JSON.stringify(receipts).includes('private'))
    const totals=await query(sponsorRewards('a'))
    assert.deepEqual([totals.directs,totals.earned],[2,'260'])
  }finally{await db.close()}
})
