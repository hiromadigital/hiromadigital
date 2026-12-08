import test from 'node:test'
import assert from 'node:assert/strict'
import { canSubmitApproval,canReviewApproval,normalizeProduct,normalizeSettings,sameApprovalValues } from '../src/app/lib/adminApprovalPolicy'
import { canDelegateAccess } from '../src/app/lib/adminAccessPolicy'
import { adminStaffPermissionForPath } from '../src/app/lib/staffPermissions'

const principal = (role:string,id='actor') => ({id:'owner',actor_id:id,role:'admin',is_admin_delegate:true,admin_access_role:role})
test('approval roles enforce separation of duties, including owner self-approval',()=>{
  assert.equal(canSubmitApproval(principal('maker')),true)
  for(const role of ['viewer','approver'])assert.equal(canSubmitApproval(principal(role)),false)
  assert.equal(canSubmitApproval({...principal('maker'),is_staff:true}),false)
  assert.equal(canReviewApproval(principal('approver'),'different-maker'),true)
  assert.equal(canReviewApproval(principal('approver'),'actor'),false)
  for(const role of ['viewer','maker'])assert.equal(canReviewApproval(principal(role),'different-maker'),false)
  assert.equal(canReviewApproval({id:'owner',role:'admin'},'owner'),false)
  assert.equal(canReviewApproval({id:'owner',role:'admin'},'maker'),true)
})
test('workflow paths do not open employee access or direct writes',()=>{
  assert.equal(canDelegateAccess(undefined,'GET'),false,'Menu groups without a URL must fail closed without crashing')
  assert.equal(canDelegateAccess('','GET'),false)
  assert.equal(canDelegateAccess('/api/admin/change-requests','POST'),true)
  assert.equal(canDelegateAccess('/api/admin/change-requests/arbitrary','POST'),false)
  assert.equal(canDelegateAccess('/api/admin/change-requests','DELETE'),false)
  assert.equal(canDelegateAccess('/api/admin/products','PATCH'),false)
  assert.equal(canDelegateAccess('/api/admin/settings','PATCH'),false)
  assert.equal(adminStaffPermissionForPath('/api/admin/change-requests','POST'),'__owner_only__')
})
test('products reject arbitrary fields, unsafe URLs, malformed amounts and booleans',()=>{
  for(const value of [{id:'overwrite'},{name:''},{price:'NaN'},{price:-1},{price:'1.001'},{price:''},{pu_value:1.2},{binary_eligible:'false'},{type:'unknown'},{barcode:'x'},{image_url:'javascript:alert(1)'},{image_url:'//evil.test/path'}]) assert.throws(()=>normalizeProduct(value))
  assert.deepEqual(normalizeProduct({barcode:' abc-123 ',price:15}),{barcode:'ABC-123',price:'15.00'})
  assert.equal(normalizeProduct({name:'Sample',type:'physical',price:100,reseller_price:90},true).is_active,true)
  assert.throws(()=>normalizeProduct({name:'Sample'},true))
})
test('settings validate the combined schedule and disallow unrelated settings',()=>{
  const before={payout_cutoff_days:'15,31',payout_date_map:'{"15":"18","31":"3"}'}
  assert.throws(()=>normalizeSettings({maintenance_mode:'true'},before))
  assert.throws(()=>normalizeSettings({payout_cutoff_days:'10,20'},before))
  assert.throws(()=>normalizeSettings({minimum_payout_amount:0},before))
  assert.throws(()=>normalizeSettings({pu_reset_month:13},before))
  assert.throws(()=>normalizeSettings({pu_reset_day:true},before))
  assert.deepEqual(normalizeSettings({minimum_payout_amount:500},before),{minimum_payout_amount:'500.00'})
  assert.equal(sameApprovalValues({a:1,b:2},{b:2,a:1}),true)
  assert.equal(sameApprovalValues({price:'10.00'},{price:'11.00'}),false)
})
