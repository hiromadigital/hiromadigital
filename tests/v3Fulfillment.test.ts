import {test} from 'node:test'
import assert from 'node:assert/strict'
import {formatAddress,previewPartner} from '../src/app/lib/v3Fulfillment'
const a={region:'Eastern Visayas',province:'Leyte',city:'Tacloban City',barangay:'Test',street:'Demo Street',zip:'6500'}
test('complete addresses and regional exceptions',()=>{
  assert.equal(formatAddress(a),'Demo Street, Test, Tacloban City, Leyte, Eastern Visayas, 6500')
  for(const key of Object.keys(a))assert.equal(formatAddress({...a,[key]:' '}),'')
  assert.equal(formatAddress({...a,zip:'123'}),'')
  assert.ok(!formatAddress({...a,province:'DIRECT'}).includes('DIRECT'))
})
test('pickup suggestions for local partners only',()=>{
  assert.equal(previewPartner(formatAddress(a),a),1)
  assert.equal(previewPartner('Sogod, Southern Leyte'),0)
  assert.equal(previewPartner('Makati'),null)
})
