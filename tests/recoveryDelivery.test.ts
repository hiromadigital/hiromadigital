import {sendPasswordCode} from '../src/app/lib/v3Email'
import test from 'node:test'
import assert from 'node:assert/strict'

test('reset retries a temporary email outage with the same message and idempotency key',async t=>{
 const env={...process.env}
 t.after(()=>{process.env=env})
 Object.assign(process.env,{V3_EMAIL_TRANSPORT:'resend',RESEND_API_KEY:'re_test',EMAIL_FROM:'test@example.test'})
 const requests:Request[]=[]
 t.mock.method(globalThis,'fetch',async(input:RequestInfo|URL,init?:RequestInit)=>{
   requests.push(new Request(input,init))
   return requests.length===1?Response.json({name:'application_error',message:'temporary',statusCode:503},{status:503}):Response.json({id:'accepted'})
 })
 assert.equal(await sendPasswordCode('demo@example.test','01234567','test'),true)
 assert.equal(requests.length,2)
 for(const request of requests){
   assert.equal(request.headers.get('idempotency-key'),'password-test')
   const body=await request.json()
   assert.match(body.html,/Reset your password/)
   assert.match(body.html,/01234567/)
   assert.match(body.text,/01234567/)
 }
})
