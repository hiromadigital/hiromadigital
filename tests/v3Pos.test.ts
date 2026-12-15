import assert from 'node:assert/strict'
import test from 'node:test'
import {posLookup,posTerms,resellerTerms} from '../src/app/lib/v3Pos'

test('POS accepts a member ID, exact username or Digital ID QR but not an affiliate link',()=>{
 assert.deepEqual(posLookup(' @DemoMember '),{username:'demomember'})
 const expected={member_id:'HRM-2026-000123'}
 assert.deepEqual(posLookup('hrm-2026-000123'),expected)
 assert.deepEqual(posLookup('http://127.0.0.1:3015/verify/member/HRM-2026-000123'),expected)
 assert.equal(posLookup('https://portal.hiromadigital.com/join/demomember'),null)
 assert.equal(posLookup(''),null)
})
test('fifth bottle stays at retail and the next starts loyalty pricing',()=>{
 assert.deepEqual(posTerms(0),{price:249,limit:5})
 assert.deepEqual(posTerms(4),{price:249,limit:1})
 assert.deepEqual(posTerms(5),{price:219,limit:10})
 assert.equal(posTerms(6).price,219)
})

test('approved reseller receipt uses the five-bottle minimum and existing ten-unit cap',()=>{
 assert.deepEqual(resellerTerms(),{price:199,minimum:5,limit:10})
})
