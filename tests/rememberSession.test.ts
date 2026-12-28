import test from 'node:test'
import assert from 'node:assert/strict'
import {rememberSession, rememberedSeconds} from '../src/app/lib/sessionPolicy'

test('members and distributor owners stay signed in for thirty days',()=>{
  assert.equal(rememberedSeconds,2592000)
  for(const role of ['reseller','city','regional','provincial']){
    assert.ok(rememberSession({role}))
    assert.equal(rememberSession({role,is_staff:true}),false)
    assert.equal(rememberSession({role,actor_id:'staff'}),false)
  }
  for(const role of ['admin','staff','unknown'])assert.equal(rememberSession({role}),false)
})
