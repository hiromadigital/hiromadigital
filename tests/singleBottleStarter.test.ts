import test from 'node:test'
import assert from 'node:assert/strict'
import {starterTerms} from '../src/app/lib/singleBottleStarter'
import {buildRegistrationPinSnapshot,parseRegistrationPinSnapshot} from '../src/app/lib/registrationPinSnapshot'

const terms = starterTerms(50,1,['rose','mint'],249)
const input = {
  ...terms, packageId:'starter',packageName:'Starter',configuredPinPrice:660,
  directAllocation:0,points:0, acquisitionTier:'city' as const,
  products:[{product_id:'rose',quantity:1,product:{price:249,reseller_price:199,city_price:179,cost_price:110,branch_price:null}}],
}
test('one customer-selected bottle at either outlet with no registration rewards',()=>{
  for (const acquisitionTier of ['city','branch'] as const) {
    const snapshot = buildRegistrationPinSnapshot({...input,acquisitionTier})
    assert.equal(snapshot.units,1)
    assert.equal(snapshot.customerPayment,249)
    assert.equal(snapshot.pinAllocation,50)
    assert.equal(snapshot.acquisitionCost,acquisitionTier==='city'?179:110)
    assert.equal(snapshot.directAllocation+snapshot.binaryAllocation,0)
    assert.deepEqual(parseRegistrationPinSnapshot(snapshot),snapshot)
  }
})
test('invalid prices, quantities and retired payouts are rejected',()=>{
  for(const price of [0,-1,249,0.009,NaN,'50']) assert.throws(()=>starterTerms(price,1,['rose'],249))
  for(const n of [0,2,10]) assert.throws(()=>starterTerms(50,n,['rose'],249))
  for(const ids of [[],['rose','rose']]) assert.throws(()=>starterTerms(50,1,ids,249))
  assert.throws(()=>buildRegistrationPinSnapshot({...input,directAllocation:1}))
  assert.throws(()=>buildRegistrationPinSnapshot({...input,products:[{...input.products[0],quantity:2}]}))
})
