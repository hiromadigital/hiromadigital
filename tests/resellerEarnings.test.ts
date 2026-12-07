import test from 'node:test'
import assert from 'node:assert/strict'
import { Client } from 'pg'
import { availableWalletBalance,lifetimeResellerEarningsQuery } from '../src/app/lib/resellerEarnings'

test('available balance excludes reserved payouts using centavo precision',()=>{
  assert.equal(availableWalletBalance(1500,500),1000)
  assert.equal(availableWalletBalance(0.3,0.1),0.2)
  assert.equal(availableWalletBalance(100,100),0)
  assert.equal(availableWalletBalance(100,150),0)
})
const connection=process.env.EARNINGS_TEST_DATABASE_URL
test('lifetime earnings include credited and historical amounts, excluding pending, overflow and other users',{skip:!connection},async()=>{
  assert.ok(['127.0.0.1','localhost'].includes(new URL(connection!).hostname))
  const db=new Client({connectionString:connection});await db.connect()
  try {
    await db.query(`BEGIN;
      CREATE TEMP TABLE commissions(id text,user_id text,type text,amount numeric,is_pair_overflow boolean);
      CREATE TEMP TABLE wallet_ledger_entries(commission_id text,user_id text,entry_type text,total_earned_delta numeric,balance_delta numeric);
      INSERT INTO commissions VALUES
        ('product','me','sponsor_point',1200,false),('weekly','me','sponsor_point',300,false),
        ('legacy','me','sponsor_point',50,false),('unilevel','me','multilevel',125,false),
        ('pending','me','multilevel',900,false),('unfunded','me','sponsor_point',800,false),
        ('overflow','me','sponsor_point',500,true),('other','other','sponsor_point',999,false),
        ('package','me','binary_pairing',999,false);
      INSERT INTO wallet_ledger_entries VALUES
        ('product','me','commission_credit',1200,1200),('weekly','me','commission_credit',300,300),
        ('legacy','me','legacy_commission_component',0,0),('unilevel','me','commission_credit',125,125),
        ('overflow','me','commission_credit',500,500),('other','other','commission_credit',999,999),
        ('package','me','commission_credit',999,999);`)
    const query=lifetimeResellerEarningsQuery('me')
    const read=()=>db.query(query.text,[...query.values])
    let row=(await read()).rows[0]
    assert.equal(Number(row.product_binary),1550);assert.equal(Number(row.unilevel),125)
    // Reservations and withdrawals are balance mutations, never new earnings.
    await db.query("INSERT INTO wallet_ledger_entries VALUES(NULL,'me','payout_reservation',0,0),(NULL,'me','payout_disbursement',0,-600)")
    row=(await read()).rows[0]
    assert.equal(Number(row.product_binary),1550);assert.equal(Number(row.unilevel),125)
    const empty=lifetimeResellerEarningsQuery('missing')
    row=(await db.query(empty.text,[...empty.values])).rows[0]
    assert.equal(Number(row.product_binary),0);assert.equal(Number(row.unilevel),0)
  } finally {await db.query('ROLLBACK');await db.end()}
})
