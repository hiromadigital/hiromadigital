import test from 'node:test'
import assert from 'node:assert/strict'
import {resolveMember} from '../src/app/dashboard/city/resolveMember'

const id='HRM-2026-000001'
test('existing reseller keeps the original single-use scan proof',async t=>{
  const fetch=t.mock.method(globalThis,'fetch',async()=>Response.json({reseller:{id:'r'},scan_proof:'token'}))
  const result=await resolveMember(id)
  assert.equal(result.kind,'reseller')
  assert.equal(fetch.mock.callCount(),1)
})
test('only a missing legacy member triggers automatic ID lookup',async t=>{
  const fetch=t.mock.method(globalThis,'fetch',async (path:string,init:RequestInit)=>{
    if(path.startsWith('/api/city/orders/'))return Response.json({},{status:404})
    assert.equal(path,'/api/city/loyalty-pos')
    assert.deepEqual(JSON.parse(String(init.body)),{step:'lookup',lookup:id})
    return Response.json({member_id:id,username:'sam',price:219,proof:'token'})
  })
  assert.equal((await resolveMember(id)).kind,'member')
  assert.equal(fetch.mock.callCount(),2)
  await assert.rejects(resolveMember(id,'someoneelse'),/username/)
})
test('a load or access error cannot switch the checkout path',async t=>{
  const fetch=t.mock.method(globalThis,'fetch',async()=>Response.json({error:'Blocked'},{status:409}))
  await assert.rejects(resolveMember(id),/Blocked/)
  assert.equal(fetch.mock.callCount(),1)
})
