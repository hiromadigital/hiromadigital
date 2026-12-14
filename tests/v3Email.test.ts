import test from 'node:test'
import assert from 'node:assert/strict'
import {sendJoinCode} from '../src/app/lib/v3Email'

test('Resend accepts only configured delivery and reports provider errors',async t=>{
  const env:NodeJS.ProcessEnv={NODE_ENV:'production',RESEND_API_KEY:'re_fake',EMAIL_FROM:'sender@example.test'}
  const send=(config=env)=>sendJoinCode('user@example.test','123456','test-id',config)
  const requests:Request[]=[]
  t.mock.method(globalThis,'fetch',async(input:RequestInfo|URL,init:RequestInit)=>{
    requests.push(new Request(input,init))
    return requests.length===1 ? Response.json({id:'fake'}) : Response.json({message:'Rejected'},{status:422})
  })
  assert.equal(await send({...env,RESEND_API_KEY:''}),false)
  assert.equal(await send({...env,V3_EMAIL_TRANSPORT:'mailpit'}),false)
  assert.equal(await send({...env,NODE_ENV:'development'}),false)
  assert.equal(requests.length,0)
  assert.equal(await send(),true)
  assert.equal(requests[0].url,'https://api.resend.com/emails')
  assert.equal(requests[0].headers.get('idempotency-key'),'join-test-id')
  const message=await requests[0].json()
  assert.deepEqual(message.to,['user@example.test'])
  assert.equal(message.from,env.EMAIL_FROM)
  assert.match(message.text,/123456/)
  assert.match(message.html,/123456/)
  assert.equal(await send(),false)
})
