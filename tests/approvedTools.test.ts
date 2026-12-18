import test from 'node:test'
import assert from 'node:assert/strict'
import {approvedToolApi,approvedToolPage,memberDestination} from '../src/app/lib/approvedTools'
import {accountMenu} from '../src/app/dashboard/reseller/navigation'

test('reseller links use shared tools or the member’s own ledger and ID',()=>{
  for(const {items} of accountMenu(false))for(const item of items){
    const page=memberDestination(item.href).split('#')[0]
    assert.ok(page==='/dashboard/reseller'||approvedToolPage(page),item.href)
  }
  assert.equal(memberDestination('/dashboard/reseller/wallet'),'/dashboard/reseller#wallet')
  assert.equal(approvedToolPage('/dashboard/admin'),false)
  assert.equal(approvedToolPage('/dashboard/reseller/points'),false)
})
test('restricted to buyer operations and payout history',()=>{
  assert.ok(approvedToolApi('/api/orders/abc123/payment','POST'))
  assert.ok(approvedToolApi('/api/reseller/wallet','GET'))
  for(const path of ['/api/reseller/wallet','/api/reseller/payouts','/api/admin/orders','/api/reseller/profile','/api/orders/a/payment/approve']){
    for(const method of ['POST','PATCH','DELETE'])assert.equal(approvedToolApi(path,method),false)
  }
  assert.equal(approvedToolApi('/api/orders/abc123/payment','PATCH'),false)
})
