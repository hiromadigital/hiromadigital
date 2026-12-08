import test from 'node:test'
import assert from 'node:assert/strict'
import { isDistributorOperational,nextDistributorStatus } from '../src/app/lib/distributorStatus'
test('activation repairs mismatched flags instead of toggling an active account off',()=>{
  assert.equal(nextDistributorStatus('active',false),'active')
  assert.equal(nextDistributorStatus('inactive',true),'active')
  assert.equal(nextDistributorStatus('inactive',false),'active')
  assert.equal(nextDistributorStatus('active',true),'inactive')
})
test('PIN recipient picker only enables accounts with active distributor profiles',()=>{
  assert.equal(isDistributorOperational('active',true),true)
  for(const status of ['active','inactive','suspended'])for(const flag of [true,false,undefined]) {
    assert.equal(isDistributorOperational(status,flag),status==='active'&&flag===true)
  }
})
