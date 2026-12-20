import test from 'node:test'
import assert from 'node:assert/strict'
import {previewQuote,proposedPrices as prices,validPrices,keys,type Member} from '../src/app/lib/v3Membership'

const customer:Member = {verified_bottles:0,approved_tier:null,approved_by:null,approved_at:null}
const approved:Member = {...customer,verified_bottles:5,approved_by:'admin',approved_at:new Date(),approved_tier:'reseller'}

test('walk-in and registered purchases through bottle five use retail',()=>{
  assert.equal(previewQuote(prices,'walk_in').unitPrice,249)
  for(let count=0;count<5;count++)
    assert.equal(previewQuote(prices,{...customer,verified_bottles:count}).unitPrice,249)
})
test('bottle six unlocks loyalty only, even a high count never grants wholesale access',()=>{
  for(const count of [5,6,1000]){
    const result=previewQuote(prices,{...customer,verified_bottles:count})
    assert.equal(result.classification,'loyalty')
    assert.equal(result.unitPrice,219)
  }
})
test('approval evidence required and independent of pricing',()=>{
  assert.equal(previewQuote(prices,approved).unitPrice,199)
  assert.equal(previewQuote(prices,{...approved,approved_tier:'dealer'}).unitPrice,189)
  assert.equal(previewQuote(prices,{...approved,verified_bottles:0}).unitPrice,199)
  assert.throws(()=>previewQuote(prices,{...approved,approved_tier:'dealer',verified_bottles:4}))
  for(const patch of [{approved_by:null},{approved_at:null},{approved_tier:null},{verified_bottles:-1}])
    assert.throws(()=>previewQuote(prices,{...approved,...patch}))
})
test('outlet acquisition and zero-revenue transfers stay separate',()=>{
  assert.equal(previewQuote(prices,'city').unitPrice,179)
  assert.deepEqual(previewQuote(prices,'branch'),{classification:'branch',unitCost:110,sale:false,unitPrice:0})
})
test('custom revisions drive quotes and preserve previous amounts',()=>{
  const custom={retail:300,loyalty:260,reseller:230,dealer:220,city:200,cost:120}
  assert.equal(previewQuote(custom,approved).unitPrice,230)
  assert.equal(previewQuote(prices,approved).unitPrice,199)
  assert.equal(previewQuote(custom,'branch').unitCost,120)
})
test('reject zero, fractions, malformed tiers, duplicate prices and inverted ladders',()=>{
  for(const k of keys)for(const value of [0,1.5,NaN,Infinity,null,'110',1000001])
    assert.equal(validPrices({...prices,[k]:value}),false)
  for(const [i,k] of keys.slice(1).entries())
    assert.equal(validPrices({...prices,[k]:prices[keys[i]]}),false)
  assert.throws(()=>previewQuote({...prices,dealer:205},approved))
  assert.equal(validPrices({...prices,override:true}),false)
})
