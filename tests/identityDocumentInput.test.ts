import test from 'node:test'
import assert from 'node:assert/strict'
import { validateIdentityDocument,normalizeIdentityDocumentNumber } from '../src/app/lib/identityDocumentInput'
import { validateIdentityDocument as serverValidate } from '../src/app/lib/identityDocument'
test('registration form shares the server ID validation without importing hashing secrets',()=>{
  for(const value of ['123','---',' A-1 ']) {
    assert.throws(()=>validateIdentityDocument('Driver’s License',value),/valid ID number/)
    assert.throws(()=>serverValidate('Driver’s License',value),/valid ID number/)
  }
  assert.equal(normalizeIdentityDocumentNumber(' ab-12 '),'AB12')
  assert.doesNotThrow(()=>validateIdentityDocument('Passport','AB-1234'))
  assert.throws(()=>validateIdentityDocument('Unknown ID','AB1234'),/valid ID type/)
})
