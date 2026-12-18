import test from 'node:test'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {sendJoinCode,sendUsername} from '../src/app/lib/v3Email'

test('welcome and recovery send only username guidance with separate delivery keys',async t=>{
  const env:NodeJS.ProcessEnv={NODE_ENV:'production',RESEND_API_KEY:'re_fake',EMAIL_FROM:'sender@example.test'}
  const requests:Request[]=[]
  t.mock.method(globalThis,'fetch',async(input:RequestInfo|URL,init:RequestInit)=>{
    requests.push(new Request(input,init))
    return Response.json({id:'fake'})
  })
  for(const kind of ['welcome','reminder'] as const){
    assert.ok(await sendUsername('user@example.test','member2',kind,'test-id',env))
    const request=requests.at(-1)!
    assert.equal(request.headers.get('idempotency-key'),kind+'-test-id')
    const message=await request.json()
    assert.deepEqual(message.to,['user@example.test'])
    assert.match(message.text,/Your username is member2\./)
    assert.doesNotMatch(message.text,/password is|token=|\d{6}/i)
  }
  assert.equal(await sendUsername('user@example.test','bad\nlink','reminder','invalid',env),false)
  assert.equal(requests.length,2)
})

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

test('loyalty registration keeps the verification email and shows the username without a welcome email',()=>{
  const route=readFileSync('src/app/api/auth/join/[sponsor]/route.ts','utf8')
  assert.match(route,/await sendJoinCode\(email,code,id\)/)
  assert.doesNotMatch(route,/sendUsername|'welcome'/)
  assert.ok(route.includes('NextResponse.json({username:user.username})'))
})
