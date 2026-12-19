import assert from 'node:assert/strict'
import test from 'node:test'
import {recoveryLookup} from '../src/app/lib/recoveryLookup'

test('credential requests accept username or email without forwarding a replacement destination',()=>{
 assert.deepEqual(recoveryLookup({step:'request',identifier:' @Example ',email:'other@example.test'}),{identifier:'example'})
 assert.deepEqual(recoveryLookup({step:'request',identifier:' Name@example.test '}),{identifier:'name@example.test'})
 assert.equal(recoveryLookup({step:'request',identifier:' '}),null)
})
test('a forgotten email requires matching personal details and cannot redirect a reminder',()=>{
 const data={step:'remind',first:'Alex',last:'Example',birthday:'1990-01-01',mobile:'+63 912 345 6789',email:'other@example.test'}
 assert.deepEqual(recoveryLookup(data),{first:data.first,last:data.last,birthday:data.birthday,mobile:'9123456789'})
 for(const key of ['first','last','birthday','mobile'])assert.equal(recoveryLookup({...data,[key]:''}),null)
 assert.equal(recoveryLookup({...data,mobile:'1234'}),null)
})
