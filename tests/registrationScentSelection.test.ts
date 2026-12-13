import test from 'node:test'
import assert from 'node:assert/strict'
import {equivalentScent,selectedScentFulfillment} from '../src/app/lib/registrationScentSelection'
import {buildRegistrationPinSnapshot} from '../src/app/lib/registrationPinSnapshot'
import {sanitizeRegistrationDraft,readRegistrationDraft} from '../src/app/lib/registrationDraft'
for(const tier of ['city','branch'] as const)test(`${tier}: scent selection preserves exactly one bottle and frozen economics`,()=>{
 const product={id:'new',name:'New scent',type:'perfume',price:249,reseller_price:199,city_price:179,branch_price:110,cost_price:110}
 const issued=buildRegistrationPinSnapshot({packageId:'starter',packageName:'Starter',configuredPinPrice:660,registration_customer_price:1000,registration_product_value:199,directAllocation:300,points:400,acquisitionTier:tier,products:[{product_id:'old',quantity:1,product}]})
 assert.equal(equivalentScent(issued,product),true)
 for(const key of ['price','reseller_price',tier==='city'?'city_price':'branch_price'] as const)assert.equal(equivalentScent(issued,{...product,[key]:Number(product[key])+1}),false)
 assert.equal(equivalentScent({...issued,units:10},product),false)
 assert.equal(equivalentScent({...issued,products:[...issued.products,...issued.products]},product),false)
})
test('selected scent is restored without persisting credentials or prices',()=>{
 const draft=sanitizeRegistrationDraft({selectedProductId:'scent',password:'secret',selected_price:1,step:4},100)
 assert.equal(readRegistrationDraft(JSON.stringify(draft),200)?.selectedProductId,'scent')
 assert.equal(JSON.stringify(draft).includes('secret'),false)
 assert.equal(JSON.stringify(draft).includes('selected_price'),false)
})

test('a paid POS release cannot be changed through the scent selection parameter',async()=>{
 const product={price:249,reseller_price:199,city_price:179,branch_price:110,cost_price:110}
 const issued=buildRegistrationPinSnapshot({packageId:'starter',packageName:'Starter',configuredPinPrice:660,registration_customer_price:1000,registration_product_value:199,directAllocation:300,points:400,acquisitionTier:'city',products:[{product_id:'released',quantity:1,product}]})
 const db={$queryRaw:async()=>[{ready:true}],posRegistrationIntake:{findFirst:async()=>({id:'paid'})}} as unknown as Parameters<typeof selectedScentFulfillment>[0]
 assert.equal(await selectedScentFulfillment(db,'pin','outlet',issued,undefined),null)
 await assert.rejects(selectedScentFulfillment(db,'pin','outlet',issued,'different'),/original package contents/)
})
