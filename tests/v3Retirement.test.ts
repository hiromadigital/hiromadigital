import test from 'node:test'
import assert from 'node:assert/strict'
import {joinOrigin} from '../src/app/lib/v3Stage'
import {retiredApi,retiredPage} from '../src/app/lib/v3Retirement'

test('preview retirement is isolated',()=>{
  const env:NodeJS.ProcessEnv={NODE_ENV:'development',DATABASE_URL:'postgres://localhost/hiroma_v3_stage',V3_JOIN_ORIGIN:'http://localhost:3013'}
  assert.equal(joinOrigin(env),env.V3_JOIN_ORIGIN)
  assert.equal(joinOrigin({...env,NODE_ENV:'production'}),null)
  for(const DATABASE_URL of ['postgres://localhost/live','postgres://remote/hiroma_v3_stage','invalid']){
    assert.equal(joinOrigin({...env,DATABASE_URL}),null)
  }
})
test('retire legacy writes, preserve reporting and V3',()=>{
  for(const path of ['process-unilevel','process-product-binary']) assert.ok(retiredApi('/api/cron/'+path,'GET'))
  for(const path of ['city/resellers/register','admin/pins','city/pos','reseller/orders']) assert.ok(retiredApi('/api/'+path,'POST'))
  for(const path of ['auth/join/test','v3/preview-orders','v3/affiliate-history','auth/me','cron/release-payouts','admin/commissions']) assert.ok(!retiredApi('/api/'+path,'POST'))
  assert.ok(!retiredApi('/api/admin/orders','GET'))
  assert.ok(retiredPage('/dashboard/admin/bonuses/unilevel'))
  assert.ok(retiredPage('/dashboard/city/resellers/register'))
  assert.ok(!retiredPage('/dashboard/admin/products'))
})
