import test from 'node:test'
import assert from 'node:assert/strict'
import { requestHostname,domainLoginDecision,domainLoginPath,isPortalAllowedOnHost,isRoleAllowedOnHost,portalForHostname } from '../src/app/lib/portalDomain'

test('actual Host selects the domain even when Next uses localhost; forwarding headers cannot override it',()=>{
  const headers = new Headers({host:'admin.hiromadigital.com:3003','x-forwarded-host':'portal.hiromadigital.com'})
  assert.equal(requestHostname({headers,nextUrl:{hostname:'localhost'}}),'admin.hiromadigital.com')
  assert.equal(requestHostname({headers:new Headers(),nextUrl:{hostname:'localhost'}}),'localhost')
})

const domains = { 'portal.hiromadigital.com':'member','distributor.hiromadigital.com':'distributor','admin.hiromadigital.com':'admin' } as const
test('each portal domain has exactly one valid login path and a role-specific entry redirect',()=>{
  for(const [host,portal] of Object.entries(domains)){
    assert.equal(portalForHostname(host),portal)
    assert.equal(domainLoginPath(host),`/login/${portal}`)
    assert.equal(domainLoginDecision(host,'/'),'redirect')
    assert.equal(domainLoginDecision(host,'/login'),'redirect')
    for(const login of ['member','distributor','admin']){
      assert.equal(domainLoginDecision(host,`/login/${login}`),login===portal?'allow':'not-found')
      assert.equal(domainLoginDecision(host,`/login/${login}/`),login===portal?'allow':'not-found')
    }
    assert.equal(domainLoginDecision(host,'/login/unknown'),'not-found')
    assert.equal(domainLoginDecision(host,`/login/${portal}/nested`),'not-found')
    assert.equal(domainLoginDecision(host,'/support'),'allow')
  }
})
test('direct authentication payloads cannot choose another portal or legacy mode on dedicated domains',()=>{
  for(const [host,portal] of Object.entries(domains)){
    for(const candidate of ['member','distributor','admin','legacy',undefined,null]) assert.equal(isPortalAllowedOnHost(host,candidate),candidate===portal)
  }
})
test('copied cross-role sessions and PIN challenges are rejected by domain',()=>{
  for(const role of ['admin','reseller','regional','provincial','city','staff']){
    assert.equal(isRoleAllowedOnHost('admin.hiromadigital.com',role),role==='admin')
    assert.equal(isRoleAllowedOnHost('portal.hiromadigital.com',role),role==='reseller')
    assert.equal(isRoleAllowedOnHost('distributor.hiromadigital.com',role),['regional','provincial','city'].includes(role))
  }
})
test('matching is exact and preserves local, preview and existing app compatibility',()=>{
  assert.equal(portalForHostname('ADMIN.HIROMADIGITAL.COM.'),'admin')
  for(const host of ['localhost','127.0.0.1','app.hiromadigital.com','hiromadigital-xi.vercel.app','admin.hiromadigital.com.evil.test','fake-admin.hiromadigital.com']){
    assert.equal(portalForHostname(host),null)
    assert.equal(domainLoginDecision(host,'/login/member'),'allow')
    assert.equal(isPortalAllowedOnHost(host,'legacy'),true)
  }
})
