import test from 'node:test'
import assert from 'node:assert/strict'
import {adminMemberGroups} from '../src/app/lib/adminMemberGroups'
import {PGlite} from '@electric-sql/pglite'

test('only effective upgrades enter the reseller directory and dealers leave loyalty',async()=>{
 const db=new PGlite()
 try{
  await db.exec(`CREATE TABLE v3_memberships(user_id text, approved_tier text, approved_at timestamptz);
   INSERT INTO v3_memberships VALUES ('v3_new',null,null),('v3_wait','reseller',now()+interval '1 day'),
   ('v3_ok','reseller',now()),('v3_dealer','dealer',now()),('legacy','reseller',now())`)
  const adapter={$queryRaw:async(sql:TemplateStringsArray)=>(await db.query(sql.join(''))).rows} as unknown as Parameters<typeof adminMemberGroups>[0]
  const {loyalty,sellers}=await adminMemberGroups(adapter)
  assert.deepEqual(loyalty.id,{startsWith:'v3_',notIn:['v3_ok','v3_dealer']})
  assert.deepEqual(sellers.OR,[{NOT:{id:{startsWith:'v3_'}}},{id:{in:['v3_ok']}}])
 }finally{await db.close()}
})
