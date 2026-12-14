import test from 'node:test'
import assert from 'node:assert/strict'
import {validSelection} from '../src/app/lib/v3Shop'

test('only available product IDs and whole quantities from the selected outlet qualify',()=>{
  const stock=[{id:'sku1',name:'Apollo',available:5}]
  assert.ok(validSelection(stock,'sku1',5))
  for(const q of [-1,0,0.5,6,NaN]) assert.equal(validSelection(stock,'sku1',q),false)
  assert.equal(validSelection([],'sku1',1),false)
  assert.equal(validSelection(stock,'Apollo',1),false)
})
