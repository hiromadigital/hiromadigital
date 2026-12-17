import test from 'node:test'
import assert from 'node:assert/strict'
import {PGlite} from '@electric-sql/pglite'
import {walletDisplayQuery,type WalletDisplay} from '../src/app/lib/resellerEarnings'

test('fresh start is scoped to the owner reset and keeps earlier earnings in history',async()=>{
 const db=new PGlite()
 try{
  await db.exec(`
    set time zone 'UTC';
    create table wallets(user_id text,balance numeric,reserved_balance numeric,total_earned numeric,total_withdrawn numeric);
    create table wallet_ledger_entries(user_id text,entry_type text,created_at timestamptz,metadata jsonb,total_earned_delta numeric,balance_delta numeric,reserved_delta numeric);
    insert into wallets values ('reset',0,0,900,0),('normal',400,0,400,0);
    insert into wallet_ledger_entries values
      ('reset','commission_credit','2026-12-10',null,900,900,0),
      ('reset','deactivation_forfeit','2026-12-18','{"source":"owner_requested_maintenance","binary_points_reset":1200}',0,-900,0),
      ('normal','deactivation_forfeit','2026-12-17','{}',0,0,0);
  `)
  async function display(id:string,day?:string){
    const q=walletDisplayQuery(id,day?new Date(day):undefined)
    return (await db.query<WalletDisplay>(q.text,q.values)).rows[0]
  }
  assert.equal((await display('normal')).earned_since_reset,null)
  assert.equal((await display('reset')).earned_since_reset,0)
  assert.equal((await display('reset','2026-12-17')).closing_available,900)
  assert.equal((await display('reset','2026-12-19')).closing_available,0)
  await db.exec(`insert into wallet_ledger_entries values
    ('reset','commission_credit','2026-12-20',null,50,50,0),
    ('reset','payout_reservation','2026-12-21',null,0,0,20);
    update wallets set balance=50,reserved_balance=20,total_earned=950 where user_id='reset';`)
  const later=await display('reset','2026-12-21')
  assert.equal(later.earned_since_reset,50)
  assert.equal(later.closing_available,50)
  assert.equal(later.total_earned,950)
 }finally{await db.close()}
})
