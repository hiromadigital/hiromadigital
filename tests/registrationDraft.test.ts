import test from 'node:test'
import assert from 'node:assert/strict'
import { sanitizeRegistrationDraft,readRegistrationDraft,DRAFT_TTL_MS } from '../src/app/lib/registrationDraft'
test('draft preserves registration progress but excludes credentials, raw PINs and government ID numbers',()=>{
 const draft=sanitizeRegistrationDraft({step:4,form:{full_name:'Sample Member',username:'sample01',mobile:'09000000000',password:'SECRET_PASSWORD',confirmPassword:'SECRET_PASSWORD',identity_document_number:'SECRET_ID',identity_document_type:'Passport'},pinId:'pin-uuid',pin_code:'SECRET_PIN',pinData:{pin_code:'SECRET_PIN'},location:{city_muni_code:'city',street:'Sample Street'},referralInput:'sponsor',selectedSlot:{parent_node_id:'node',parent_username:'parent',position:'left'},pos:{}},1000)
 const json=JSON.stringify(draft)
 for(const secret of ['SECRET_PASSWORD','SECRET_ID','SECRET_PIN'])assert.ok(!json.includes(secret))
 const restored=readRegistrationDraft(json,2000)!
 assert.equal(restored.step,4);assert.equal(restored.pinId,'pin-uuid');assert.equal(restored.form.full_name,'Sample Member');assert.equal(restored.location.street,'Sample Street');assert.equal(restored.selectedSlot?.position,'left')
})
test('expired, corrupt and incompatible drafts cannot be restored',()=>{
 const raw=JSON.stringify(sanitizeRegistrationDraft({step:4},1000))
 assert.equal(readRegistrationDraft(raw,1000+DRAFT_TTL_MS+1),null)
 assert.equal(readRegistrationDraft('{bad'),null)
 assert.equal(readRegistrationDraft('{"version":0}'),null)
 assert.equal(readRegistrationDraft(raw,999),null)
 assert.equal(sanitizeRegistrationDraft({step:99}).step,1)
})
