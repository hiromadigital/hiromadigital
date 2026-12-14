import test from 'node:test'
import assert from 'node:assert/strict'
import { retiredPackageInput } from '../src/app/lib/retiredPackageEditing'
const input={name:'Starter',price:660,registration_customer_price:2998,registration_product_value:1800,products:[{product_id:'fixture-product',quantity:10}]}
test('retained package editing accepts product/pricing changes but rejects retired bonus and upgrade fields',()=>{
  assert.equal(retiredPackageInput(input).products[0].quantity,10)
  for(const field of ['direct_referral_bonus','pairing_bonus_value','upgrade_paths','direct_referral_cap_enabled'])
    assert.throws(()=>retiredPackageInput({...input,[field]:0}),/retired/)
  for(const quantity of [0,-1,1.5,10001]) assert.throws(()=>retiredPackageInput({...input,products:[{product_id:'fixture-product',quantity}]}))
  assert.throws(()=>retiredPackageInput({...input,products:[...input.products,...input.products]}),/unique/)
})


test('Starter remains editable before cutover only when uniquely identified', async()=>{
  const {getEditableRegistrationPackageId}=await import('../src/app/lib/compensationRetirement')
  const pending={ready:false,active:false,version:null,effective_at:null,registration_package_id:null}
  const db=(rows: {id:string}[])=>({$queryRaw:async()=>rows}) as unknown as Parameters<typeof getEditableRegistrationPackageId>[0]
  assert.equal(await getEditableRegistrationPackageId(db([{id:'starter'}]),pending),'starter')
  assert.equal(await getEditableRegistrationPackageId(db([]),pending),null)
  assert.equal(await getEditableRegistrationPackageId(db([{id:'a'},{id:'b'}]),pending),null)
  assert.equal(await getEditableRegistrationPackageId(db([]),{...pending,active:true,registration_package_id:'retained'}),'retained')
})
