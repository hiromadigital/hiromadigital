import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'
import { isAdminOwner } from '../src/app/lib/adminAccessPolicy'

function harness(options: { user?: unknown; ready?: boolean } = {}) {
  let reads=0
  const mocks:Record<string,unknown>={
    'next/server':{NextResponse:{json:(body:unknown,init?:ResponseInit)=>new Response(JSON.stringify(body),init)}},
    '@/app/lib/auth':{getCurrentUser:async()=>'user' in options?options.user:{role:'admin',id:'owner'}},
    '@/app/lib/adminAccessPolicy':{isAdminOwner},
    '@/app/lib/adminActivity':{withAdminActivity:async(_req:unknown,action:()=>unknown)=>action()},
    '@/app/lib/compensationRetirement':{COMPENSATION_RETIREMENT_MIGRATION:'fixture',getCompensationRetirement:async()=>({ready:options.ready!==false,active:options.ready!==false,version:'product-only-registration-v1'})},
    '@/app/lib/prisma':{default:{$queryRaw:async()=>{reads++;return[{registrations:0,direct_amount:'0',binary_amount:'0'}]}}},
  }
  const exports:any={}
  const code=ts.transpileModule(readFileSync('src/app/api/admin/settings/registration-bonuses/route.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
  vm.runInThisContext(`(function(exports,require){${code}\n})`)(exports,(name:string)=>{if(!(name in mocks))throw Error(`Unexpected import ${name}`);return mocks[name]})
  return {get:()=>exports.GET(),patch:()=>exports.PATCH(),reads:()=>reads}
}
test('retirement status is owner-only and no role can re-enable bonuses through the legacy settings API',async()=>{
  for(const user of [null,{role:'city'},{role:'reseller'},{role:'admin',is_staff:true},{role:'admin',is_admin_delegate:true}]){
    const h=harness({user})
    assert.equal((await h.get()).status,403)
    assert.equal((await h.patch()).status,403)
    assert.equal(h.reads(),0)
  }
  const owner=harness()
  assert.equal((await owner.patch()).status,410)
  assert.equal(owner.reads(),0)
})
test('retirement status never reports active without the cutover migration',async()=>{
  assert.equal((await harness({ready:false}).get()).status,503)
  const response=await harness().get()
  const body=await response.json()
  assert.equal(response.status,200)
  assert.equal(body.direct_referral_enabled,false)
  assert.equal(body.package_binary_enabled,false)
  assert.equal(body.pu_per_leg,1)
})
