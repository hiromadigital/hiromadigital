import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {PGlite} from '@electric-sql/pglite'
import {claimRewardSms,deliverReward,rewardMessage,type RewardNotice} from '../src/app/lib/rewardNotice'

const affiliate={affiliate:50,sponsor_override:0,available:false,mobile:'09123456789'}
test('one short private message per receipt without buyer, commission type or balance status',async()=>{
  assert.equal(rewardMessage(affiliate),'Congratulations! You earned PHP 50 in Hiroma Digital Rewards. Open My Wallet to see the details. Thank you for sharing Hiroma with everyone!')
  assert.equal(rewardMessage(affiliate).length,140)
  const override={...affiliate,affiliate:0,sponsor_override:10,available:true}
  assert.match(rewardMessage(override),/PHP 10 in Hiroma Digital Rewards/)
  assert.doesNotMatch(rewardMessage(override),/pending/)
  assert.match(rewardMessage({...affiliate,affiliate:250}),/PHP 250/)
  let calls=0
  const send=async()=>{calls++;return {success:true}}
  assert.equal(await deliverReward(affiliate,false,send),'disabled')
  assert.equal(await deliverReward({...affiliate,mobile:'09123456789,09123456788'},true,send),'invalid_mobile')
  assert.equal(await deliverReward(affiliate,true,send),'accepted')
  assert.equal(calls,1)
  assert.equal(await deliverReward(override,true,async()=>{throw Error()}),'unconfirmed')
  for(const r of [affiliate,override,{...override,sponsor_override:100}]){
    const text=rewardMessage(r)
    assert.doesNotMatch(text,/affiliate|override|pending|available|withdraw|referral|09123456789/i)
    assert.ok(text.length<=160&&/^[A-Za-z0-9 .!]+$/.test(text))
  }
})

test('runtime can claim only a settled commission once and cannot overwrite the outcome',async()=>{
  const db=new PGlite()
  try{
    await db.exec(`
      create role hiroma_app_runtime;create role anon;create role authenticated;create role service_role;
      create table v3_sale_submissions(ticket uuid primary key,payment_ref text,buyer_id text,outlet_id text,approved boolean);
      create table v3_retail_receipts(payment_ref text,member_id text,outlet_id text,sponsor_id text,affiliate int,sponsor_override int);
      create table users(id text,mobile text,role text,status text,login_disabled boolean);
      create table v3_member_balances(user_id text,verified_bottles int);
      grant select on all tables in schema public to hiroma_app_runtime;
      insert into users values ('s','09123456789','reseller','active',false);
      insert into v3_retail_receipts values ('one','b','shop','s',50,0),('two','b','shop','s',0,10),('zero','b','shop','s',0,0);
      insert into v3_sale_submissions select gen_random_uuid(),payment_ref,'b','shop',true from v3_retail_receipts;
      insert into v3_sale_submissions values(gen_random_uuid(),'one','b','shop',false);
    `)
    await db.exec(readFileSync('prisma/v3-release-candidate/reward-sms.sql','utf8'))
    await db.exec('set role hiroma_app_runtime')
    const tickets=await db.query<{ticket:string}>('select ticket from v3_sale_submissions')
    const claimed:RewardNotice[]=[]
    for(const {ticket} of tickets.rows){
      const q=claimRewardSms(ticket)
      claimed.push(...(await db.query<RewardNotice>(q.text,q.values)).rows)
      assert.equal((await db.query(q.text,q.values)).rows.length,0)
    }
    assert.deepEqual(claimed.map(r=>r.affiliate+r.sponsor_override).sort(),[10,50])
    assert.equal((await db.query("update v3_reward_sms set status='accepted'")).affectedRows,2)
    assert.equal((await db.query("update v3_reward_sms set status='unconfirmed'")).affectedRows,0)
  }finally{await db.close()}
})
