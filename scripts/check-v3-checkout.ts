// Only run on a disposable, unseeded copy of the local enrollment fixture.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Client} from 'pg'
import {checkout} from '../src/app/api/city/loyalty-pos/checkout'
import prisma from '../src/app/lib/prisma'

async function test(){
 const url=new URL(process.env.DATABASE_URL!)
 assert.equal(url.host,'127.0.0.1:55441')
 assert.equal(url.pathname,'/hiroma_v3_stage')
 assert.equal(url.search,'')
 url.username='postgres'; const db=new Client({connectionString:url.href})
 await db.connect()
 try{
  const read=(file:string)=>readFileSync('prisma/v3-release-candidate/'+file+'.sql','utf8')
  for(const f of ['rewards-readonly','retail-settlement'])await db.query(read(f))
  await db.query("GRANT SELECT ON users,products,inventory,distributor_profiles TO hiroma_app_runtime; GRANT INSERT,SELECT,UPDATE ON walk_in_member_scan_proofs TO hiroma_app_runtime; GRANT SELECT ON v3_memberships,v3_referrals TO hiroma_app_runtime")
  await db.query(read('test-pos-phase1').split(" FOR step IN")[0]+
   " INSERT INTO v3_load_submissions(outlet_id,payment_ref,pesos) VALUES(city,'MOCK123',50); UPDATE v3_load_submissions SET approved=true,reviewer='preview_main' WHERE payment_ref='MOCK123'; END $$;")
  await db.query("SET ROLE hiroma_app_runtime")
  const {member_id,username}=(await db.query("SELECT member_id,username FROM v3_memberships m JOIN users u ON u.id=m.user_id JOIN v3_referrals r USING(user_id) WHERE verified_bottles=0 AND status='active' AND NOT login_disabled AND approved_tier IS NULL LIMIT 1")).rows[0]
  const origin='http://localhost:3016'
  const send=(body:object,owner='preview_tacloban')=>checkout(new Request(origin,{method:'POST',body:JSON.stringify(body)}),owner,origin)
  const lookup={step:'lookup',lookup:origin+'/verify/member/'+member_id}
  const quote=await (await send(lookup)).json()
  assert.equal(quote.username,username)
  assert.equal(quote.price,249)
  assert.equal(quote.stock[0].available,7)
  assert.equal(quote.balance,50)
  const sale={step:'complete',memberId:member_id,proof:quote.proof,product:quote.stock[0].id,quantity:1,price:249,amount:249,paidAndHandedOver:true,method:'gcash',reference:'TEST001'}
  assert.equal((await send(sale,'preview_sogod')).status,409)
  assert.equal((await send({...sale,quantity:2,amount:498})).status,409)
  const simultaneous=await Promise.all([send(sale),send(sale)])
  assert.deepEqual(simultaneous.map(r=>r.status).sort(),[200,409])
  assert.equal((await send(sale)).status,409)
  assert.equal((await db.query('SELECT amount FROM v3_reward_credits')).rowCount,0)
  const approve=()=>prisma.$executeRaw`UPDATE v3_sale_submissions SET approved=true,reviewer='preview_main' WHERE payment_ref='TEST001' AND approved IS NULL`
  assert.deepEqual((await Promise.all([approve(),approve()])).sort(),[0,1])
  assert.equal((await db.query('SELECT amount::int FROM v3_reward_credits')).rows[0].amount,50)
  const after=await (await send({...lookup,lookup:username})).json()
  assert.equal(after.count,1)
  assert.equal(after.balance,0)
  assert.equal(after.stock[0].available,6)
  const branch='preview_sogod'
  async function submitBranch(quantity:number,price:number,reference:string){
    const q=await (await send(lookup,branch)).json()
    assert.equal(q.price,price)
    assert.equal(q.balance,undefined)
    const res=await send({...sale,proof:q.proof,quantity,price,amount:quantity*price,reference},branch)
    assert.equal(res.status,200,await res.text())
    const held=await db.query("SELECT available::int FROM v3_checkout_stock WHERE owner_id=$1 AND id=$2",[branch,sale.product])
    assert.equal(held.rows[0].available,q.stock[0].available-quantity)
  }
  await db.query("INSERT INTO v3_load_submissions(outlet_id,payment_ref,pesos) VALUES('preview_tacloban','RELEASE1',50); UPDATE v3_load_submissions SET approved=true,reviewer='preview_main' WHERE payment_ref='RELEASE1'")
  const funded=await (await send(lookup)).json()
  assert.equal((await send({...sale,proof:funded.proof,reference:'RELEASE1'})).status,409)
  const fresh=await (await send(lookup)).json()
  assert.equal((await send({...sale,proof:fresh.proof,reference:'DECLINE1'})).status,200)
  const load=async()=>Number((await db.query("SELECT balance FROM v3_checkout_outlets WHERE id='preview_tacloban'")).rows[0].balance)
  assert.equal(await load(),0)
  await db.query("UPDATE v3_sale_submissions SET approved=false,reviewer='preview_main' WHERE payment_ref='DECLINE1'")
  const restored=await (await send(lookup)).json()
  assert.equal(restored.balance,50)
  assert.equal(restored.stock[0].available,6)
  assert.equal(restored.count,1)
  await submitBranch(4,249,'BRANCH01')
  await db.query("UPDATE v3_sale_submissions SET approved=true,reviewer='preview_main' WHERE payment_ref='BRANCH01'")
  await submitBranch(1,219,'BRANCH02')
  await db.query("UPDATE v3_sale_submissions SET approved=true,reviewer='preview_main' WHERE payment_ref='BRANCH02'")
  assert.equal(await load(),50)
  const final=await (await send(lookup,branch)).json()
  assert.equal(final.count,6)
  assert.equal(final.stock[0].available,2)
  assert.equal((await db.query("SELECT count(*)::int n FROM v3_retail_receipts")).rows[0].n,3)
  assert.equal((await db.query("SELECT count(*)::int n FROM v3_sale_submissions WHERE approved IS NULL")).rows[0].n,0)
  assert.equal((await db.query("SELECT sum(reserved_quantity)::int n FROM inventory WHERE product_id='preview_athena' AND owner_id IN ('preview_tacloban','preview_sogod')")).rows[0].n,2)
  await db.query("RESET ROLE")
  const amounts=await db.query("SELECT bucket,sum(amount)::int n FROM v3_reward_credits GROUP BY bucket")
  assert.deepEqual(Object.fromEntries(amounts.rows.map(r=>[r.bucket,r.n])),{affiliate:250,override:10,pool:10})
  console.log('City funding, rejection, replay, stock, branch transition, sponsor and pool verified')
 }finally{await db.end();await prisma.$disconnect()}
}
void test()
