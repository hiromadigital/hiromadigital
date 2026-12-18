import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {PGlite} from '@electric-sql/pglite'

test('loyalty withdrawals are backed, verified and reserved without personal purchases',async()=>{
 const db=new PGlite()
 try{
 await db.exec(`
 CREATE ROLE hiroma_app_runtime; CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
 CREATE TABLE users(id text primary key,role text,full_name text default 'Member',status text default 'active',login_disabled boolean default false,email text default 'a@test',identity_document_hash text default 'h',identity_document_type text default 'Passport',two_factor_enabled boolean default true);
 CREATE TABLE v3_memberships(user_id text primary key,approved_tier text,verified_bottles int default 0);
 CREATE TABLE v3_member_verification(user_id text,state text,doc_hash text,doc_type text);
 CREATE TABLE v3_referrals(user_id text,verified_email text);
 CREATE TABLE payment_methods(id text,user_id text,account_name text,account_number text,bank_name text,type text,status text,is_enabled boolean);
 CREATE TABLE v3_wallet_entries(beneficiary text,amount int,bucket text);
 INSERT INTO users(id,role) VALUES('v3_a','reseller'),('admin','admin'),('other','admin');
 INSERT INTO v3_memberships(user_id) VALUES('v3_a');
 INSERT INTO v3_member_verification VALUES('v3_a','submitted','h','Passport');
 INSERT INTO v3_referrals VALUES('v3_a',NULL);
 INSERT INTO payment_methods VALUES('m','v3_a','Member','0000',null,'gcash','approved',true);
 INSERT INTO v3_wallet_entries VALUES('v3_a',50,'affiliate'),('v3_a',50,'affiliate'),('v3_a',500,'pool');
 GRANT SELECT ON ALL TABLES IN SCHEMA public TO hiroma_app_runtime;
 `)
 await db.exec(readFileSync('prisma/v3-release-candidate/loyalty-withdrawals.sql','utf8'))
 const value=async(sql:string)=>(await db.query<{v:string}>('select ('+sql+')::text as v')).rows[0].v
 const request=(n=1,amount=100,method='m')=>value(`v3_request_withdrawal('v3_a','00000000-0000-4000-8000-00000000000${n}',${amount},'${method}')`)
 const review=(n:number,state:string,admin='admin')=>value(`v3_review_withdrawal('${admin}','00000000-0000-4000-8000-00000000000${n}','${state}','sample')`)
 const balances=()=>value("select concat(earned,',',pending,',',available) from v3_member_balances")
 assert.equal(await request(),'verify')
 await db.exec("update v3_member_verification set state='approved'")
 assert.equal(await request(),'verify')
 await db.exec("update v3_referrals set verified_email='a@test';update v3_memberships set approved_tier='reseller'")
 assert.equal(await request(),'ineligible')
 await db.exec("update v3_memberships set approved_tier=null;set role hiroma_app_runtime")
 assert.equal(await request(1,99),'balance')
 assert.equal(await request(1,101),'balance')
 assert.equal(await request(1,100,'wrong'),'method')
 assert.equal(await request(),'ok')
 assert.equal(await request(),'replay')
 await db.exec("reset role")
 await assert.rejects(db.exec("delete from payment_methods"),/open withdrawal/)
 await db.exec("set role hiroma_app_runtime")
 assert.equal(await request(2),'open')
 assert.equal(await balances(),'100,100,0')
 assert.equal(await review(1,'paid'),'false')
 assert.equal(await review(1,'rejected'),'true')
 assert.equal(await balances(),'100,0,100')
 assert.equal(await request(2),'ok')
 assert.equal(await review(2,'processing'),'true')
 assert.equal(await review(2,'paid','other'),'false')
 assert.equal(await review(2,'paid'),'true')
 assert.equal(await review(2,'rejected'),'false')
 assert.equal(await balances(),'100,0,0')
 assert.equal(await request(3),'balance')
 }finally{await db.close()}
})
