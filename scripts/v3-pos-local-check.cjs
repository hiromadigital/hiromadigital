// Run only in a disposable sandbox clone. Successful tests consume demo inventory.
const assert=require('node:assert/strict')
const {Client}=require('pg')
const bcrypt=require('bcryptjs')
const crypto=require('node:crypto')
const url=new URL(process.env.DATABASE_URL)
const origin=process.env.V3_JOIN_ORIGIN
assert.equal(url.hostname,'127.0.0.1')
assert.equal(url.port,'55439')
assert.equal(url.pathname,'/hiroma_v3_stage')
assert.equal(origin,'http://127.0.0.1:3015')
const db=new Client({connectionString:url.href})
const password=crypto.randomBytes(24).toString('hex')
const owners=['preview_sogod','preview_tacloban']
async function login(username){
 const res=await fetch(origin+'/api/auth/login',{method:'POST',headers:{origin,'Content-Type':'application/json'},body:JSON.stringify({username,password,portal:'distributor'})})
 assert.equal(res.status,200)
 const cookie=res.headers.get('set-cookie').split(';')[0]
 return async (body,status=200)=>{
  const response=await fetch(origin+'/api/city/loyalty-pos',{method:'POST',headers:{cookie,origin,'Content-Type':'application/json'},body:JSON.stringify(body)})
  const data=await response.json()
  if(status)assert.equal(response.status,status,data.error)
  return {...data,status:response.status}
 }
}
const counts=async()=> (await db.query('select (select count(*) from orders) orders,(select count(*) from commissions) commissions,(select count(*) from wallet_ledger_entries) wallet')).rows[0]
async function run(){
 await db.connect()
 const hash=await bcrypt.hash(password,10)
 try{
 const unlocked=await db.query("update users set password_hash=$1,login_disabled=false where id=any($2) and login_disabled and password_hash='!' and role='city'",[hash,owners])
 assert.equal(unlocked.rowCount,2)
 const load=crypto.randomUUID()
 await db.query("insert into v3_city_load_requests values($1,'preview_tacloban',5000,$2)",[load,load.toUpperCase()])
 await db.query("insert into v3_city_reviews values($1,'preview_main',true)",[load])
 const before=await counts()
 const [branch,city]=await Promise.all(['demo_sogod','demo_tacloban'].map(login))
 const {rows:[m]}=await db.query("select u.id,username,member_id from users u join v3_memberships m on m.user_id=u.id join v3_referrals r on r.user_id=u.id where verified_bottles=0 and u.id like 'v3_%' and u.status='active' and not u.login_disabled and not exists(select from v3_affiliate_events where buyer_id=u.id) limit 1")
 assert.ok(m)
 const lookup={step:'lookup',lookup:'@'+m.username}
 const qr={step:'lookup',lookup:origin+'/verify/member/'+m.member_id}
 const a=await branch(lookup),b=await city(qr)
 assert.equal(a.member_id,b.member_id)
 assert.ok(!a.stock.some(s=>s.id==='preview_athena')&&b.stock.some(s=>s.id==='preview_athena'))
 const sale=(q,product,quantity)=>({step:'complete',memberId:q.member_id,proof:q.proof,price:q.price,product,quantity,paidAndHandedOver:true})
 const order=sale(a,'preview_apollo',4)
 await city(order,409)
 await branch({...order,price:219},409)
 await branch({...order,paidAndHandedOver:false},400)
 await branch(sale(a,'preview_athena',1),409)
 const pair=await Promise.all([branch(order),branch(order)])
 assert.equal(pair[0].receipt,pair[1].receipt)
 assert.equal(pair[0].count,4)
 await branch({...order,quantity:2},409)
 console.log('PASS outlet stock, payment, price, scan ownership and duplicate checkout')
 const c=await branch(qr)
 assert.equal(c.limit,1)
 await city(sale(b,'preview_athena',2),409)
 const race=await Promise.all([branch(sale(c,'preview_hades',1),0),city(sale(b,'preview_athena',1),0)])
 assert.deepEqual(race.map(x=>x.status).sort(),[200,409])
 const sixth=await city(lookup)
 assert.equal(sixth.price,219)
 const last=await city(sale(sixth,'preview_circe',1))
 assert.equal(last.count,6)
 const replay=await city(sale(sixth,'preview_circe',1))
 assert.equal(replay.receipt,last.receipt)
 const cityEntries=await db.query("select delta,retained,pool from v3_city_report where receipt=$1",[last.receipt])
 assert.deepEqual(cityEntries.rows,[{delta:-20,retained:0,pool:10}])
 const {rows:[ledger]}=await db.query('select sum(amount)::int affiliate,sum(override_amount)::int override,sum(pool_amount)::int pool,count(*)::int events from v3_affiliate_events where buyer_id=$1',[m.id])
 assert.deepEqual(ledger,{affiliate:250,override:10,pool:10,events:3})
 assert.deepEqual(await counts(),before)
 const {rows:[totals]}=await db.query("select sum(h.units)::int units,count(distinct s.owner_id)::int outlets from v3_pos_sales s join v3_stock_holds h using(member_id,request_id) where s.member_id=$1 and h.state='sold'",[m.id])
 assert.deepEqual(totals,{units:6,outlets:2})
 console.log('PASS fifth-bottle race, sixth-bottle pricing, two outlets, stock, simulated rewards and legacy isolation')
 }finally{
 await db.query("update users set password_hash='!',login_disabled=true where id=any($1) and password_hash=$2",[owners,hash])
 }
}
run().catch(e=>{console.error(e.message);process.exitCode=1}).finally(()=>db.end())
