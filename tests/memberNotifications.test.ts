import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {PGlite} from '@electric-sql/pglite'
import {notificationPage,readNotifications} from '../src/app/lib/memberNotifications'

test('notifications are scoped, persistent, and separate purchases, upgrades and rewards',async()=>{
 const db=new PGlite()
 try{
  await db.exec(`
    create role hiroma_app_runtime;create role anon;create role authenticated;create role service_role;
    create table users(id text primary key,username text);
    create table products(id text,name text,price int);
    create table v3_referrals(user_id text,sponsor_id text,verified_at timestamptz);
    create table v3_sale_submissions(ticket uuid,units int,price int,approved boolean,reviewed_at timestamptz,submitted_at timestamptz,product_id text,buyer_id text,payment_ref text);
    create table v3_memberships(user_id text,approved_tier text,approved_at timestamptz);
    create table v3_retail_receipts(payment_ref text,settled_at timestamptz,affiliate int,sponsor_override int,sponsor_id text);
    create table notifications(type text,id uuid,user_id text,created_at timestamptz,title text,message text,read_at timestamptz);
    insert into users values('v3_a','ann'),('v3_b','ben');
    insert into products values('p','Victoria',249);
    insert into v3_referrals values('v3_b','v3_a',now());
    insert into v3_sale_submissions values(gen_random_uuid(),5,249,true,now(),now(),'p','v3_b','private');
    insert into v3_retail_receipts values('private',now(),250,0,'v3_a');
    insert into v3_memberships values('v3_b','reseller',now());
    grant select on all tables in schema public to hiroma_app_runtime;
  `)
  await db.exec(readFileSync('prisma/v3-release-candidate/notification-reads.sql','utf8'))
  await db.exec('set role hiroma_app_runtime')
  async function feed(id:string){
   const q=notificationPage(id,1,true)
   return (await db.query<{report:{unread:number;rows:{title:string;id:string}[]}}>(q.text,q.values)).rows[0].report
  }
  async function mark(id:string,event:string|null){
   const q=readNotifications(id,event)
   await db.query(q.text,q.values)
  }
  const a=await feed('v3_a'),b=await feed('v3_b')
  assert.equal(a.unread,2)
  assert.equal(b.unread,3)
  assert.match(JSON.stringify(a),/₱250/)
  assert.doesNotMatch(JSON.stringify(a),/private|Victoria/)
  assert.match(JSON.stringify(b),/Loyalty pricing unlocked/)
  await mark('v3_a',b.rows[0].id)
  assert.equal((await feed('v3_a')).unread,2)
  await mark('v3_a',a.rows[0].id)
  assert.equal((await feed('v3_a')).unread,1)
  await mark('v3_a',null)
  assert.equal((await feed('v3_a')).unread,0)
  assert.equal((await feed('v3_b')).unread,3)
  await db.exec("reset role;insert into v3_sale_submissions values(gen_random_uuid(),1,219,true,now(),now(),'p','v3_b','two');insert into v3_retail_receipts values('two',now(),0,10,'v3_a');set role hiroma_app_runtime")
  assert.equal((await feed('v3_a')).rows[0].title,'Sponsorship override')
  assert.equal((await feed('v3_b')).unread,4)
 }finally{await db.close()}
})
