import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {PGlite} from '@electric-sql/pglite'

test('admin upgrade preserves zero bottles and sponsorship, rejects repeat and unauthorized approvals',async()=>{
 const db=new PGlite()
 try {
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE hiroma_app_runtime;
   CREATE TABLE users(id text PRIMARY KEY,role text,username text,member_id text,status text DEFAULT 'active',
     login_disabled boolean DEFAULT false,admin_access_managed boolean DEFAULT false,
     two_factor_enabled boolean DEFAULT true,two_factor_pin_hash text DEFAULT 'fixture');
   CREATE TABLE v3_memberships(user_id text PRIMARY KEY,verified_bottles integer DEFAULT 0,
     approved_tier text,approved_at timestamptz,approved_by text,returning_authorization text,
     CONSTRAINT v3_memberships_check CHECK(approved_tier IS NULL));
   CREATE TABLE v3_sale_submissions(buyer_id text,approved boolean);
   CREATE TABLE v3_referrals(user_id text,sponsor_id text);
   INSERT INTO users(id,role,username,member_id) VALUES('owner','admin','owner','A'),
     ('agent','admin','agent','B'),('v3_test','reseller','sample','HRM-1');
   UPDATE users SET admin_access_managed=true WHERE id='agent';
   INSERT INTO v3_memberships(user_id) VALUES('v3_test');
   INSERT INTO v3_referrals VALUES('v3_test','sponsor');`)
  await db.exec(readFileSync('prisma/v3-release-candidate/admin-reseller-upgrade.sql','utf8'))
  const approve=async(actor:string,bottles=0)=>(await db.query<{id:string|null}>(
   "SELECT v3_admin_upgrade_reseller($1,'HRM-1','sample',$2) id",[actor,bottles])).rows[0].id
  assert.equal(await approve('agent'),null)
  assert.equal(await approve('v3_test'),null)
  assert.equal(await approve('owner',1),null)
  await db.exec("INSERT INTO v3_sale_submissions VALUES('v3_test',NULL)")
  assert.equal(await approve('owner'),null)
  await db.exec("UPDATE v3_sale_submissions SET approved=false; SET ROLE authenticated")
  await assert.rejects(approve('owner'),/permission denied/)
  await db.exec('RESET ROLE; SET ROLE hiroma_app_runtime')
  assert.equal(await approve('owner'),'v3_test')
  assert.equal(await approve('owner'),null)
  await db.exec('RESET ROLE')
  assert.deepEqual((await db.query('SELECT approved_tier,approved_by,verified_bottles,sponsor_id FROM v3_memberships JOIN v3_referrals USING(user_id)')).rows,
    [{approved_tier:'reseller',approved_by:'owner',verified_bottles:0,sponsor_id:'sponsor'}])
  await db.exec('CREATE TABLE orders(buyer_id text,status text)')
  await db.exec(readFileSync('prisma/v3-release-candidate/admin-reseller-downgrade.sql','utf8'))
  const stamp=(await db.query<{stamp:string}>('SELECT extract(epoch from approved_at)::text stamp FROM v3_memberships')).rows[0].stamp
  const undo=async(actor:string,version=stamp)=>(await db.query<{previous:{id:string}|null}>(
    "SELECT v3_admin_downgrade_reseller($1,'HRM-1','sample',0,$2) previous",[actor,version])).rows[0].previous
  assert.equal(await undo('agent'),null)
  assert.equal(await undo('owner','old'),null)
  await db.exec("INSERT INTO orders VALUES('v3_test','pending')")
  assert.equal(await undo('owner'),null)
  await db.exec("UPDATE orders SET status='delivered';SET ROLE authenticated")
  await assert.rejects(undo('owner'),/permission denied/)
  await db.exec('RESET ROLE; SET ROLE hiroma_app_runtime')
  assert.equal((await undo('owner'))?.id,'v3_test')
  assert.equal(await undo('owner'),null)
  await db.exec('RESET ROLE')
  assert.deepEqual((await db.query('SELECT approved_tier,approved_by,verified_bottles,sponsor_id FROM v3_memberships JOIN v3_referrals USING(user_id)')).rows,
    [{approved_tier:null,approved_by:null,verified_bottles:0,sponsor_id:'sponsor'}])
  assert.equal(await approve('owner'),'v3_test')
  assert.equal(await undo('owner'),null)
 }finally{await db.close()}
})
