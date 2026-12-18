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

test('approved reseller receipt uses the configured minimum and existing ten-unit cap',()=>{
 assert.equal(resellerTerms(3,1).price,219)
 assert.equal(resellerTerms(3,2).price,219)
 assert.equal(resellerTerms(4,3).price,219)
 assert.deepEqual(resellerTerms(3,3),{price:199,minimum:3,limit:10})
})

import {bottlePrice} from '../src/app/lib/bottlePrice'
test('reseller volume pricing only changes eligible physical bottles',()=>{
 assert.equal(bottlePrice('physical',199,2,3),219)
 assert.equal(bottlePrice('physical',199,3,3),199)
 assert.equal(bottlePrice('physical',249,1,3),249)
 assert.equal(bottlePrice('digital',199,1,3),199)
})
