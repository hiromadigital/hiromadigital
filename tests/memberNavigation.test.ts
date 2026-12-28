import assert from 'node:assert/strict'
import test from 'node:test'
import {accountMenu,memberSection} from '../src/app/dashboard/reseller/navigation'

test('outlet and link registrations share navigation labels and order',()=>{
 const legacy=accountMenu(false).flatMap(g=>g.items)
 const member=accountMenu(true).flatMap(g=>g.items)
 assert.deepEqual(legacy.map(i=>i.label),member.filter(i=>i.href!=='#verification').map(i=>i.label))
 for(const item of member)assert.equal(memberSection(item.href.slice(1),false).label,item.label)
 assert.equal(new Set(legacy.map(i=>i.href)).size,legacy.length)
 assert.equal(new Set(member.map(i=>i.href)).size,member.length)
})
test('member notifications and fallback routes resolve without leaking preview verification links',()=>{
 assert.equal(memberSection('notifications',false).id,'notifications')
 assert.equal(memberSection('',false).id,'progress')
 assert.equal(memberSection('verification',true).id,'progress')
 assert.equal(memberSection('verification',false).id,'verification')
})

test('live loyalty members get a separate wallet menu without changing reseller or preview routes',async()=>{
 const {loyaltyMenu}=await import('../src/app/dashboard/reseller/navigation')
 const menu=loyaltyMenu(false).flatMap(g=>g.items)
 assert.equal(menu.filter(item=>item.href==='#wallet').length,1)
 for(const id of ['payment-methods','withdrawals','my-payouts','transactions']){
   assert.equal(memberSection(id,false,true).id,id)
   assert.equal(memberSection(id,true,true).id,'progress')
   assert.equal(memberSection(id,false,false).id,'progress')
 }
})

test('starter pickup is available only in live loyalty navigation',()=>{
 assert.equal(memberSection('upgrade',false,true).label,'Upgrade to Reseller')
 assert.equal(memberSection('upgrade',true,true).id,'progress')
 assert.equal(memberSection('upgrade',false,false).id,'progress')
})
