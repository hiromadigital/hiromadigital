import test from 'node:test'
import assert from 'node:assert/strict'
import {checkoutDetails} from '../src/app/lib/v3Checkout'
import {outlets} from '../src/app/lib/v3Shop'

test('pickup payment follows the matched partner and excludes recipient details',()=>{
  const pickup=(i:number,p:string)=>checkoutDetails(outlets[i],p,'Test Buyer','09000000000','')
  assert.equal(pickup(0,'cash_on_pickup').phone,null)
  assert.ok(pickup(1,'cash_on_pickup').error)
  assert.equal(pickup(1,'bank_transfer').payment,'bank_transfer')
  assert.ok(pickup(0,'payment_after_shipping_quote').error)
  assert.ok(pickup(2,'gcash').error)
})
test('main delivery requires contact details and quote before payment',()=>{
  const check=(name:string,phone:string)=>checkoutDetails(outlets[2],'payment_after_shipping_quote',name,phone,'')
  assert.ok(check('Test','09000000000').error)
  assert.ok(check('Test Buyer','123').error)
  assert.equal(check('Test Buyer','+63 900 000 0000').phone,'09000000000')
})
