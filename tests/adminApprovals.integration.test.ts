import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import vm from 'node:vm'
import ts from 'typescript'
import { Pool } from 'pg'
import * as policy from '../src/app/lib/adminApprovalPolicy'
import { adminActorMetadata } from '../src/app/lib/adminAuditPolicy'

// Never use a local .env production connection for these tests.
const connectionString=process.env.TEST_DATABASE_URL || (process.env.CI==='true'?process.env.DATABASE_URL:undefined)
test('approval transactions enforce roles, immutable snapshots, stale detection, rollback and exactly-once application', {skip:!connectionString},async()=>{
  const target=new URL(connectionString!)
  assert.ok(['localhost','127.0.0.1','postgres'].includes(target.hostname)&&/test/i.test(target.pathname),'Use an isolated local test database.')
  const pool=new Pool({connectionString,max:8})
  const schema='admin_approval_test_'+randomUUID().replaceAll('-','')
  let failAudit=false
  const query=(db:any,strings:TemplateStringsArray,...values:unknown[])=>db.query(strings.reduce((sql:string,part:string,i:number)=>sql+(i?'$'+i:'')+part,''),values)
  const run=async(fn:any)=>{
    const db=await pool.connect()
    try{
      await db.query('BEGIN');await db.query(`SET LOCAL search_path TO "${schema}"`)
      const tx={
        $queryRaw:async(strings:TemplateStringsArray,...values:unknown[])=>(await query(db,strings,...values)).rows,
        $executeRaw:async(strings:TemplateStringsArray,...values:unknown[])=>(await query(db,strings,...values)).rowCount,
        systemSetting:{
          findMany:async()=> (await db.query('SELECT * FROM system_settings')).rows,
          upsert:async({where,create}:any)=>db.query('INSERT INTO system_settings(key,value,updated_by) VALUES($1,$2,$3) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value,updated_by=EXCLUDED.updated_by',[where.key,create.value,create.updated_by]),
        },
        product:{
          create:async({data}:any)=>{const keys=Object.keys(data);return(await db.query(`INSERT INTO products(id,${keys.join(',')}) VALUES($1,${keys.map((_,i)=>'$'+(i+2)).join(',')}) RETURNING *`,[randomUUID(),...Object.values(data)])).rows[0]},
          update:async({where,data}:any)=>{const keys=Object.keys(data);return(await db.query(`UPDATE products SET ${keys.map((k,i)=>`${k}=$${i+2}`).join(',')} WHERE id=$1 RETURNING *`,[where.id,...Object.values(data)])).rows[0]},
        },
      }
      const result=await fn(tx);await db.query('COMMIT');return result
    }catch(e){await db.query('ROLLBACK');throw e}finally{db.release()}
  }
  const source=ts.transpileModule(readFileSync('src/app/lib/adminApprovals.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
  const exports:any={}
  const mocks:any={
    'node:crypto':{randomUUID},'./prisma':{default:{$transaction:run}},'./adminApprovalPolicy':policy,'./adminAuditPolicy':{adminActorMetadata},
    './auditLog':{createRequiredAuditLog:async(tx:any,event:any)=>{if(failAudit)throw new Error('audit unavailable');await tx.$executeRaw`INSERT INTO audit_events(event) VALUES(${JSON.stringify(event)}::jsonb)`}},
  }
  vm.runInThisContext(`(function(exports,require){${source}\n})`)(exports,(name:string)=>{assert.ok(name in mocks,name);return mocks[name]})
  const owner:any={id:'owner',role:'admin',full_name:'Owner',username:'owner'}
  const user=(id:string,role:string,ownerId='owner')=>({id:ownerId,role:'admin',full_name:id,username:id,actor_id:id,actor_name:id,is_admin_delegate:true,admin_access_role:role})
  const maker=user('maker','maker'),approver=user('approver','approver'),viewer=user('viewer','viewer')
  const submit=(u=maker,extra:any={})=>exports.submitAdminChange(u,{action:'product_create',reason:'Create a new sample product',client_request_id:randomUUID(),values:{name:'Sample',type:'physical',price:'100',reseller_price:'90'},...extra})
  const decide=(id:string,u=approver,decision='approve',reason='Reviewed independently')=>exports.decideAdminChange(u,{id,decision,reason})
  const q=async(sql:string,values:unknown[]=[])=>{const c=await pool.connect();try{await c.query(`SET search_path TO "${schema}"`);return await c.query(sql,values)}finally{c.release()}}
  try{
    await pool.query(`CREATE SCHEMA "${schema}"`)
    await q(`CREATE TABLE users(id TEXT PRIMARY KEY,role TEXT,status TEXT,login_disabled BOOLEAN DEFAULT false,admin_access_managed BOOLEAN DEFAULT false);
      INSERT INTO users(id,role,status,admin_access_managed) VALUES('owner','admin','active',false),('maker','admin','active',true),('approver','admin','active',true),('viewer','admin','active',true),('other-owner','admin','active',false);
      CREATE TABLE admin_access_accounts(user_id TEXT PRIMARY KEY,owner_id TEXT,access_role TEXT,is_active BOOLEAN DEFAULT true);
      INSERT INTO admin_access_accounts(user_id,owner_id,access_role) VALUES('maker','owner','maker'),('approver','owner','approver'),('viewer','owner','viewer');
      CREATE TABLE products(id TEXT PRIMARY KEY,name TEXT,barcode TEXT UNIQUE,description TEXT,type TEXT,price NUMERIC(10,2),cost_price NUMERIC(10,2),regional_price NUMERIC(10,2),provincial_price NUMERIC(10,2),city_price NUMERIC(10,2),branch_price NUMERIC(10,2),reseller_price NUMERIC(10,2),image_url TEXT,is_active BOOLEAN,pu_value INT,binary_eligible BOOLEAN);
      CREATE TABLE system_settings(key TEXT PRIMARY KEY,value TEXT,updated_by TEXT);
      CREATE TABLE audit_events(event JSONB);`)
    await q(readFileSync('prisma/migrations/20261204090000_admin_change_approvals/migration.sql','utf8').replace(/^BEGIN;/,'').replace(/COMMIT;\s*$/,''))
    assert.equal((await q("SELECT relrowsecurity FROM pg_class WHERE oid='admin_change_requests'::regclass")).rows[0].relrowsecurity,true)
    for(const u of [viewer,approver,{...owner,is_staff:true}])await assert.rejects(submit(u),/Maker|governance/)
    const client=randomUUID();const request=await submit(maker,{client_request_id:client})
    assert.equal((await submit(maker,{client_request_id:client})).id,request.id)
    assert.equal((await q('SELECT * FROM products')).rowCount,0,'Submission must not change live products')
    for(const u of [maker,viewer,{...owner,id:'other-owner'}])await assert.rejects(decide(request.id,u),/independent|not found/)
    const results=await Promise.allSettled([decide(request.id),decide(request.id)])
    assert.equal(results.filter(r=>r.status==='fulfilled').length,1)
    assert.equal((await q('SELECT * FROM products')).rowCount,1,'Concurrent decisions apply once')
    await assert.rejects(q("UPDATE admin_change_requests SET status='pending' WHERE id=$1",[request.id]),/decided once/)
    const product=(await q('SELECT * FROM products')).rows[0]
    const update=await submit(maker,{action:'product_update',target_id:product.id,values:{price:110}})
    await q('UPDATE products SET price=120 WHERE id=$1',[product.id])
    assert.equal((await decide(update.id)).status,'stale')
    assert.equal((await q('SELECT price FROM products')).rows[0].price,'120.00')
    const settings=await submit(maker,{action:'settings_update',values:{minimum_payout_amount:650}})
    failAudit=true;await assert.rejects(decide(settings.id),/audit unavailable/);failAudit=false
    assert.equal((await q('SELECT * FROM system_settings')).rowCount,0,'Audit failure rolls back setting changes')
    assert.equal((await q('SELECT status FROM admin_change_requests WHERE id=$1',[settings.id])).rows[0].status,'pending')
    assert.equal((await decide(settings.id)).status,'approved')
    assert.equal((await q('SELECT value FROM system_settings')).rows[0].value,'650.00')
    const rejected=await submit();await assert.rejects(decide(rejected.id,approver,'reject','short'),/10/)
    assert.equal((await decide(rejected.id,approver,'reject','Not a suitable change')).status,'rejected')
    const cancelled=await submit();assert.equal((await decide(cancelled.id,maker,'cancel')).status,'cancelled')
    const revoked=await submit();await q("UPDATE admin_access_accounts SET access_role='viewer' WHERE user_id='approver'")
    await assert.rejects(decide(revoked.id),/independent/)
    await q("UPDATE admin_access_accounts SET access_role='approver' WHERE user_id='approver'")
    await q("UPDATE admin_access_accounts SET is_active=false WHERE user_id='maker'")
    await assert.rejects(decide(revoked.id),/no longer has access/)
    await assert.rejects(q('UPDATE admin_change_requests SET proposed_values=\'{}\' WHERE id=$1',[revoked.id]),/immutable/)
    await assert.rejects(q('DELETE FROM admin_change_requests'),/cannot be deleted/)
    await assert.rejects(q('TRUNCATE admin_change_requests'),/cannot be deleted/)
    assert.ok((await q("SELECT * FROM audit_events WHERE event->>'activity_type'='admin_change_approved'")).rowCount!>0)
  }finally{await pool.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await pool.end()}
})
