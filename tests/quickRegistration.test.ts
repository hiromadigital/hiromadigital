import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {PGlite} from '@electric-sql/pglite'
import {suggestId} from '../src/app/lib/suggestId'
import {encryptProof,decryptProof} from '../src/app/lib/memberProof'

test('OCR suggestions decline ambiguous passport numbers and proof is member-bound',()=>{
 assert.equal(suggestId('Passport','PASSPORT NO. P1234567A'),'P1234567A')
 assert.equal(suggestId('Passport','P1234567A\nP9999999A'),'')
 const old=process.env.KYC_ENCRYPTION_SECRET
 try{
  process.env.KYC_ENCRYPTION_SECRET='x'.repeat(32)
  const data={number:'P1234567A',id:'sample',selfie:'test'}
  const bytes=encryptProof('member',data)
  assert.deepEqual(decryptProof('member',bytes),data)
  assert.throws(()=>decryptProof('other',bytes))
 }finally{if(old===undefined)delete process.env.KYC_ENCRYPTION_SECRET;else process.env.KYC_ENCRYPTION_SECRET=old}
})

test('deferred registration preserves identity registry and requires both checks for payouts',async()=>{
 const db=new PGlite()
 try{
  await db.exec(`
    create role hiroma_app_runtime;create role anon;create role authenticated;create role service_role;
    create table users(id text primary key,role text,full_name text,birthday date,email text,identity_document_type text,identity_document_hash text,status text default 'active',login_disabled boolean default false);
    create table payouts(user_id text,status text);
    create table identity_account_limits(identity_hash text primary key,count int,max_allowed int,updated_at timestamptz);
    grant select,insert,update on users,payouts to hiroma_app_runtime;
    insert into users(id,role) values ('admin','admin');
  `)
  for(const f of ['migrations/20261103090000_lifetime_person_account_limit/migration','v3-release-candidate/registration','v3-release-candidate/quick-registration'])await db.exec(readFileSync('prisma/'+f+'.sql','utf8'))
  await db.exec("set role hiroma_app_runtime")
  await assert.rejects(db.exec("insert into users(id,role,full_name,birthday) values ('old','reseller','Legacy Example','1990-01-01')"))
  await db.exec(`begin;
    insert into users(id,role,full_name) values ('v3_a','reseller','Test Example');
    update users set birthday='1991-02-03' where id='v3_a';
    insert into v3_memberships(user_id) values ('v3_a');
    insert into v3_referrals(user_id,sponsor_id,verified_email,mobile) values ('v3_a','admin',null,'09000000000');
    insert into v3_member_verification(user_id,pending_email) values ('v3_a','test@example.test');
    commit;`)
  const payout="insert into payouts values('v3_a','pending')"
  await assert.rejects(db.exec(payout),/KYC/)
  await db.exec("update users set email='test@example.test' where id='v3_a';update v3_referrals set verified_email='test@example.test' where user_id='v3_a'")
  await assert.rejects(db.exec(payout),/KYC/)
  await db.exec(`update v3_member_verification set state='submitted',proof='test',submitted_at=now(),doc_hash='hash',doc_type='Passport';
    update users set identity_document_hash='hash',identity_document_type='Passport' where id='v3_a';
    update v3_member_verification set state='approved',proof=null,reviewer='admin',reviewed_at=now();`)
  await db.exec(payout)
  await assert.rejects(db.exec("update users set identity_document_hash=null where id='v3_a'"))
  await db.exec('reset role')
  assert.equal((await db.query('select * from person_account_memberships')).rows.length,1)
  assert.equal((await db.query('select * from person_account_documents')).rows.length,1)
 }finally{await db.close()}
})
