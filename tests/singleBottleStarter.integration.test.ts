import {purchaseHistory} from '../src/app/lib/purchaseHistory'
import {randomUUID} from 'node:crypto'
import {registrationRewards} from '../src/app/lib/starterMode'
import {buildRegistrationPinSnapshot} from '../src/app/lib/registrationPinSnapshot'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {saveStarter,starterTerms} from '../src/app/lib/singleBottleStarter'
import { PrismaClient } from '@prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'
import { createUnilevelDatabase } from './fixtures/unilevelFixture'

const migrations=['20261202120000_add_separate_admin_access','20261204090000_admin_change_approvals',
  '20261211120000_explicit_registration_pricing','20261211121000_correct_referral_manila_date','20261211130000_scope_registration_pricing_to_city',
  '20261211140000_align_branch_registration_customer_total','20261211150000_equivalent_registration_fulfillment',
  '20261212010000_branch_sale_funded_stock','20261213010000_registration_bonus_policy']
for(const reprice of [false,true]) for(const branch of [false,true]) test((reprice?'Repriced ':'')+(branch?'Branch ':'City ')+'new outlet appears in PIN Manager, accepts Starter issuance and registers one reseller',
 {skip:!process.env.UNILEVEL_INTEGRATION_DATABASE_URL,timeout:90000},async()=>{
  const f=await createUnilevelDatabase(process.env.UNILEVEL_INTEGRATION_DATABASE_URL!,true,migrations)
  const prisma=new PrismaClient({adapter:new PrismaPg({connectionString:f.runtimeUrl,max:4})})
  try {
    const scenario=await f.memberFixture(2,branch,false,true)
    await f.owner.query('UPDATE products SET reseller_price=199,city_price=179 WHERE id=$1',[scenario.product])
    const secondScent='zz-'+randomUUID(), unrelated='other-'+randomUUID()
    const linked=reprice?[scenario.product,secondScent].sort():[scenario.product]
    if(reprice) for(const productId of [secondScent,unrelated]) {
      await f.owner.query("INSERT INTO products(id,name,type,price,cost_price,reseller_price,city_price,pu_value) VALUES($1,$1,'physical',249,110,199,179,1)",[productId])
    }
    const before=(await f.owner.query('SELECT * FROM pins ORDER BY id')).rows
    for(const name of ['20261213020000_retire_recruitment_compensation','20261213030000_registration_scent_selection','20261213040000_single_bottle_starter','20261213050000_member_activation','20261213060000_city_load_wallet','20261213070000_five_level_team_sales','20261213080000_single_identity_active_sponsors','20261213090000_activation_before_product_volume','20261213100000_starter_catalog_prices']){
      await f.owner.query(readFileSync('prisma/migrations/'+name+'/migration.sql','utf8'))
    }
    await f.owner.query('SELECT configure_financial_runtime_role($1)',[new URL(f.runtimeUrl).username])
    const id=(await f.owner.query('SELECT registration_package_id FROM compensation_retirements')).rows[0].registration_package_id
    const {starterPricing,loadPerBottle}=await import('../src/app/lib/starterPricing')
    await assert.rejects(starterPricing(prisma),/unavailable/)
    await assert.rejects(prisma.$transaction(async tx=>{
      await tx.product.update({where:{id:scenario.product},data:{price:249,reseller_price:190,city_price:170,cost_price:100,branch_price:100}})
      await saveStarter(tx,id,starterTerms(59,1,[scenario.product],249))
      assert.deepEqual(await starterPricing(tx),{price:249,reseller_price:190,city_price:170,cost_price:100})
      assert.equal(await loadPerBottle(tx),59)
      throw Error('rollback CIRCE pricing check')
    }),/rollback CIRCE pricing check/)
    const apply=(pin:number)=>prisma.$transaction(tx=>saveStarter(tx,id,starterTerms(pin,1,linked,249)),{isolationLevel:'Serializable'})
    await assert.rejects(apply(80),/distributor cost/)
    const {updated}=await apply(50)
    assert.equal(Number(updated.registration_customer_price)-Number(updated.registration_product_value),50)
    assert.equal(Number(updated.pairing_bonus_value),600)
    assert.equal((await f.runtime.query('SELECT quantity FROM package_products WHERE package_id=$1',[id])).rows[0].quantity,1)
    const rewards = await registrationRewards(prisma,updated)
    assert.deepEqual(rewards,{directAllocation:0,points:0})
    const products = await prisma.packageProduct.findMany({where:{package_id:id},include:{product:true}})
    for (const acquisitionTier of ['city','branch'] as const) {
      const snapshot = buildRegistrationPinSnapshot({...updated,...rewards,products,packageId:id,packageName:updated.name,configuredPinPrice:updated.price,acquisitionTier})
      assert.equal(snapshot.pinAllocation,50)
      assert.equal((await f.runtime.query('SELECT registration_snapshot_is_valid($1,$2) valid',[snapshot,id])).rows[0].valid,true)
    }
    assert.deepEqual((await f.owner.query('SELECT * FROM pins ORDER BY id')).rows,before)
    const { NextRequest } = await import('next/server')
    const appRoot = require('node:path').resolve('src/app')+require('node:path').sep
    for (const key of Object.keys(require.cache)) if(key.startsWith(appRoot)) delete require.cache[key]
    const auth = require.resolve('../src/app/lib/auth')
    const original = require.cache[auth]
    const previous = globalThis.prisma
    globalThis.prisma = prisma
    let actor:{id:string;role:string;username:string;full_name:string}={id:scenario.adminId,role:'admin',username:'owner',full_name:'Test Owner'}
    const secret=randomUUID()+randomUUID()
    process.env.IDENTITY_HASH_SECRET=secret
    process.env.FINANCIAL_OPERATION_HASH_SECRET=secret
    process.env.JWT_SECRET=secret
    const sms=require.resolve('../src/app/lib/sms')
    require.cache[sms]={exports:{sendSMS:async()=>({success:false}),smsWelcomeDistributor:()=>''}} as NodeModule
    require.cache[auth]={exports:{...require(auth),getCurrentUser:async()=>actor}} as NodeModule
    try {
      const dbModule=require('../src/app/lib/prisma')
      assert.ok(dbModule.default===prisma)
      const outlets=require('../src/app/api/admin/distributors/route')
      const base='http://localhost/api/'
      const post=(path:string,payload:object,method='POST')=>new NextRequest(base+path,{method,headers:{'Content-Type':'application/json',origin:'http://localhost'},body:JSON.stringify(payload)})
      const srp=reprice?309:249, memberPrice=reprice?209:199, rate=srp-memberPrice
      const productsApi=require('../src/app/api/admin/products/route')
      const patch=(price:number,securityPin:string,old=249)=>productsApi.PATCH(post('admin/products',{
        id:scenario.product,srp:price,reseller_price:209,city_price:189,cost_price:120,branch_price:120,securityPin,
        expectedPrices:old===249?{price:249,reseller_price:199,city_price:179,cost_price:110,branch_price:0}:
          {price:old,reseller_price:209,city_price:189,cost_price:120,branch_price:120},
        starterIdsConfirmed:linked
      },'PATCH'))
      if(reprice){
        const hash=await require('bcryptjs').hash('432165',4)
        await f.owner.query('UPDATE users SET two_factor_enabled=true,two_factor_pin_hash=$2 WHERE id=$1',[scenario.adminId,hash])
        assert.notEqual((await patch(srp,'000000')).status,200)
        assert.equal((await patch(180,'432165')).status,409)
        const changed=await patch(srp,'432165')
        assert.equal(changed.status,200,(await changed.json()).error)
        assert.equal((await patch(315,'432165')).status,409)
        const synced=await prisma.product.findUniqueOrThrow({where:{id:secondScent}})
        assert.deepEqual([synced.price,synced.reseller_price,synced.city_price,synced.cost_price,synced.branch_price].map(Number),[309,209,189,120,120])
        assert.equal(Number((await prisma.product.findUniqueOrThrow({where:{id:unrelated}})).price),249)
        await assert.rejects(f.owner.query('UPDATE products SET price=300 WHERE id=$1',[secondScent]),/Starter scents/)

      }
      const created=await outlets.POST(post('admin/distributors',{
        full_name:'Test Outlet',username:'qa.outlet',email:'outlet@example.test',mobile:'09000000002',password:'Local-test-only2026!',dist_level:branch?'branch':'city',
      address: 'Test Street, Test Barangay, Sogod, Southern Leyte',
      street_address: 'Test Street',
      zip_code: '6606',
      region_code: '080000000',
      region_name: 'Eastern Visayas',
      province_code: '086400000',
      province_name: 'Southern Leyte',
      city_muni_code: '086417000',
      city_muni_name: 'Sogod',
      barangay_code: '086417001',
      barangay_name: 'Test Barangay',
      }))
      const result=await created.json()
      assert.ok(created.ok,result.error)
      const outlet=result.distributor.id
      const listing=await outlets.GET(new NextRequest(base+'admin/distributors?pageSize=200&parent_level=city,branch'))
      const listed=(await listing.json()).distributors.find((d:{id:string})=>d.id===outlet)
      assert.equal(listed.status,'active')
      assert.equal(listed.distributor_profile.is_active,true)
      assert.equal(listed.distributor_profile.dist_level,branch?'branch':'city')
      const {POST}=require('../src/app/api/admin/pins/route')
      const issue=async(patch:Record<string,unknown>)=>POST(new NextRequest('http://localhost/api/admin/pins',{
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
          package_id:id,city_dist_id:outlet,quantity:2,pin_type:'registration',
          expected_unit_price:branch?0:rate,workflow:branch?'internal_transfer':'paid_sale',
          ...(branch?{}:{payment_method:'cash',payment_reference:'TEST-123',payment_sender_name:'Fixture',payment_datetime:new Date().toISOString()}),...patch
        })
      }))
      assert.equal((await issue({pin_type:'upgrade'})).status,410)
      assert.equal((await issue({expected_unit_price:99})).status,409)
      assert.equal((await issue({quantity:1.5})).status,400)
      assert.equal((await issue({package_id:'legacy-silver'})).status,410)
      assert.equal((await issue({workflow:branch?'paid_sale':'internal_transfer'})).status,400)
      if (!branch) assert.equal((await issue({payment_reference:''})).status,400)
      assert.equal(await prisma.pin.count(),before.length)
      const response=await issue({})
      const data=await response.json()
      assert.equal(response.status,200,data.error)
      assert.equal(data.sale_value,branch?0:rate*2)
      assert.equal(data.pins,undefined)
      const pins=await prisma.pin.findMany({where:branch?{funding_pin_transfer_id:data.source_id}:{funding_order_id:data.source_id}})
      assert.equal(pins.length,2)
      if(reprice) assert.equal((await patch(315,'432165',srp)).status,409)
      for (const pin of pins) {
        assert.equal(pin.status,branch?'in_transit':'unused')
        assert.equal(pin.registration_points_snapshot,0)
        assert.equal(pin.registration_units_snapshot,1)
      }
      const {GET}=require('../src/app/api/admin/pins/route')
      const masked=await GET(new NextRequest('http://localhost/api/admin/pins?status=all&all_dates=true'))
      assert.ok((await masked.json()).pins.every((p:{pin_code:string})=>p.pin_code.startsWith('•')))
      const selection=await GET(new NextRequest('http://localhost/api/admin/pins?status=unused&all_dates=true&city_dist_id='+outlet))
      const options=(await selection.json()).pins
      assert.deepEqual(options.map((p:{pin_code:string})=>p.pin_code).sort(),branch?[]:pins.map(p=>p.pin_code).sort())
      const routes=require('../src/app/api/admin/pins/transactions/route')
      const second=await issue({payment_reference:'TEST-456'})
      assert.equal(second.status,200)
      const url='http://localhost/api/admin/pins/transactions'
      const list=await routes.GET(new NextRequest(url+'?from=2020-01-01&to=2099-01-01'))
      const ledger=await list.json()
      const batches=ledger.batches.filter((b:{kind:string})=>b.kind!=='Legacy PIN')
      assert.equal(batches.length,2)
      assert.equal(batches[0].total,2)
      assert.equal(batches[0].amount,branch?0:rate*2)
      assert.ok(!JSON.stringify(ledger).includes(pins[0].pin_code))
      const filtered=await routes.GET(new NextRequest(url+'?from=2020-01-01&to=2099-01-01&search='+data.reference_number))
      assert.equal((await filtered.json()).total,1)
      const exportResult=await routes.POST(new NextRequest(url,{method:'POST',headers:{origin:'http://localhost'},body:JSON.stringify({ids:pins.map(p=>p.id),action:'export'})}))
      assert.equal(exportResult.status,200)
      const detail=await routes.POST(new NextRequest(url,{method:'POST',headers:{origin:'http://localhost'},body:JSON.stringify({ids:batches.find((b:{reference:string})=>b.reference===data.reference_number).ids,action:'view'})}))
      assert.deepEqual((await detail.json()).pins.map((p:{pin_code:string})=>p.pin_code).sort(),pins.map(p=>p.pin_code).sort())
      const denied=await routes.POST(new NextRequest(url,{method:'POST',headers:{origin:'https://invalid.example'},body:JSON.stringify({ids:[pins[0].id],action:'view'})}))
      assert.equal(denied.status,403)
      const audit=(await f.owner.query(`SELECT activity_type,user_id,metadata,description FROM audit_logs
        WHERE metadata->>'path'='/api/admin/pins/transactions'`)).rows
      assert.equal(audit.length,8)
      for(const pin of pins) assert.ok(!JSON.stringify(audit).includes(pin.pin_code))
      const requests=audit.filter(row=>row.activity_type==='admin_request_started')
      assert.equal(new Set(requests.map(row=>row.metadata.audit_request_id)).size,3)
      for(const event of ['pin_codes_exported','pin_codes_viewed','admin_request_failed']){
        const record=audit.find(row=>row.activity_type===event)
        assert.equal(record.user_id,scenario.adminId)
        const related=audit.filter(row=>row.metadata.audit_request_id===record.metadata.audit_request_id)
        assert.ok(related.some(row=>row.activity_type==='admin_request_started'))
        if(event==='admin_request_failed'){
          assert.equal(record.metadata.http_status,403)
          assert.equal(related.length,2)
        }else{
          assert.deepEqual([...record.metadata.pin_ids].sort(),pins.map(pin=>pin.id).sort())
          assert.ok(related.some(row=>row.activity_type==='admin_request_completed' && row.metadata.http_status===200))
        }
      }
      actor={id:outlet,role:'city',username:'qa.outlet',full_name:'Test Outlet'}
      const handlers:Record<string,any>={
        '/api/city/pins/verify':require('../src/app/api/city/pins/verify/route'),
        '/api/city/resellers/verify-referral':require('../src/app/api/city/resellers/verify-referral/route'),
        '/api/city/resellers/check-name':require('../src/app/api/city/resellers/check-name/route'),
        '/api/city/resellers':require('../src/app/api/city/resellers/route'),
      }
      async function request(path:string,payload:object){
        const response=await handlers[path].POST(post(path.slice(5),payload))
        return {status:response.status,data:await response.json()}
      }
      const verify=()=>request('/api/city/pins/verify',{pin_code:pins[0].pin_code})
      if(branch){
        assert.notEqual((await verify()).status,200)
        const {PATCH}=require('../src/app/api/pin-transfers/[id]/route')
        const receive=()=>PATCH(post('pin-transfers/'+data.source_id,{action:'received'},'PATCH'),{params:Promise.resolve({id:data.source_id})})
        const received=await receive()
        assert.equal(received.status,200,(await received.json()).error)
        assert.equal((await receive()).status,409)
      }
      await f.owner.query('BEGIN; SET LOCAL session_replication_role=replica')
      await f.owner.query("UPDATE users SET username='qa.sponsor' WHERE id=$1",[scenario.members[2]])
      await f.owner.query("UPDATE users SET username='qa.pending' WHERE id=$1",[scenario.members[0]])
      await f.owner.query("INSERT INTO member_activation(user_id,pin_id) SELECT user_id,pin_id FROM reseller_profiles WHERE user_id=$1",[scenario.members[0]])
      await f.owner.query('INSERT INTO inventory(id,owner_id,product_id,quantity,reserved_quantity,updated_at) VALUES($1,$2,$3,2,1,now())',[randomUUID(),outlet,scenario.product])
      await f.owner.query('COMMIT')
      const checked=await verify()
      assert.equal(checked.status,200,checked.data.error)
      assert.equal(checked.data.pin.scent_choices[0].available,1)
    const applicant = {
      name: 'Local Test Member',
      birthday: '1998-03-02',
      birthplace: 'Sogod',
      identity_document_type: 'Passport',
      identity_document_number: 'LOCALQA123456',
      mobile: '09000000001',
      email: 'qa.registration@example.test',
    }
    const plan = await request('/api/city/resellers/check-name', applicant)
    assert.equal(plan.status, 200, JSON.stringify(plan))
    assert.ok(plan.data.proposed_username)
    const body = {
      full_name: applicant.name,
      first_name: 'Local',
      middle_name: 'Test',
      last_name: 'Member',
      suffix: '',
      no_middle_name: false,
      username: plan.data.proposed_username,
      email: applicant.email,
      mobile: applicant.mobile,
      password: 'Registration-QA-only-2026!',
      birthday: applicant.birthday,
      birthplace: applicant.birthplace,
      identity_document_type: applicant.identity_document_type,
      identity_document_number: applicant.identity_document_number,
      address: 'Test Street, Test Barangay, Sogod, Southern Leyte',
      street_address: 'Test Street',
      zip_code: '6606',
      region_code: '080000000',
      region_name: 'Eastern Visayas',
      province_code: '086400000',
      province_name: 'Southern Leyte',
      city_muni_code: '086417000',
      city_muni_name: 'Sogod',
      barangay_code: '086417001',
      barangay_name: 'Test Barangay',
      pin_id: pins[0].id,
      selected_product_id:scenario.product,
      referrer_username: 'qa.sponsor',
      actual_parent_node_id: scenario.members[0],
      actual_position: 'left',
      identity_confirmation: null,
      pos_intake_id: null,
    }
    const invalid=await request('/api/city/resellers',{...body,selected_product_id:null})
    assert.equal(invalid.status,409)
    const verification=await request('/api/city/resellers/verify-referral',{username:'qa.pending'})
    assert.equal(verification.status,409)
    assert.match(verification.data.error,/not completed activation.*fully activated reseller.*placement parent/)
    const pendingSponsor=await request('/api/city/resellers',{...body,referrer_username:'qa.pending'})
    assert.equal(pendingSponsor.status,409,pendingSponsor.data.error)
    assert.equal(pendingSponsor.data.error,verification.data.error)
    const registration=await request('/api/city/resellers',body)
    assert.equal(registration.status,200,registration.data.error)
    assert.equal(registration.data.package.total_price,srp)
    assert.equal(registration.data.package.pin_price,rate)
    assert.equal((await prisma.pin.findUniqueOrThrow({where:{id:pins[0].id}})).status,'used')
    const retry=await request('/api/city/resellers',body)
    assert.equal(retry.status,200)
    assert.equal(retry.data.operation_reference,registration.data.operation_reference)
    const account=await prisma.user.findUniqueOrThrow({where:{id:registration.data.reseller.id}})
    const duplicate=await request('/api/city/resellers/check-name',applicant)
    assert.equal(duplicate.status,409)
    // Fixture identities predate enrollment. Attempt a second enrollment with a different ID.
    await assert.rejects(f.owner.query(`
      UPDATE users target SET full_name=existing.full_name,birthday=existing.birthday
      FROM users existing WHERE target.id=$1 AND existing.id=$2`,
      [scenario.members[1],account.id]),/already has a reseller account/)
    await assert.rejects(f.owner.query(`
      INSERT INTO binary_tree_nodes(id,user_id,parent_id,position,sponsor_id)
      VALUES($1,$2,$3,'right',$3)`,[randomUUID(),scenario.members[1],scenario.members[0]]),/activated reseller/)

    await assert.rejects(f.owner.query('UPDATE binary_tree_nodes SET sponsor_id=$1 WHERE user_id=$2',[scenario.members[0],account.id]),/immutable/)
    await assert.rejects(f.owner.query('UPDATE binary_tree_nodes SET parent_id=$1 WHERE user_id=$2',[scenario.members[1],account.id]),/immutable/)
    const progress=async()=> (await f.runtime.query('SELECT bottles,goal,activated_at FROM member_activation WHERE user_id=$1',[account.id])).rows[0]
    assert.deepEqual(await progress(),{bottles:1,goal:10,activated_at:null})
    assert.equal((await f.runtime.query('SELECT product_binary_weekly_pair_eligible($1) eligible',[account.id])).rows[0].eligible,false)
    const previousActor=actor
    actor={...actor,id:account.id,role:'reseller'}
    const commissionApi=require('../src/app/api/reseller/commissions/route')
    const catalog=require('../src/app/api/reseller/products/route')
    const shop=()=>catalog.GET(new NextRequest('http://localhost/api/reseller/products?seller_id='+outlet))
    assert.equal((await commissionApi.GET(new NextRequest('http://localhost/api/reseller/commissions'))).status,403)
    if(branch) assert.equal((await (await shop()).json()).products.find((p:{id:string})=>p.id===scenario.product)?.price,srp)
    else assert.equal((await shop()).status,409)
    const history=()=>purchaseHistory(prisma,account.id,1)
    const first=(await history())!.receipts
    assert.equal(first.length,1)
    assert.equal(first[0].kind,branch?'Hiroma Branch':'City Distributor')
    assert.equal(first[0].total,srp)
    assert.equal(first[0].items[0].quantity,1)
    assert.equal(first[0].stamps,1)
    assert.equal(await purchaseHistory(prisma,outlet,1),null)
    const buy=async(qty:number,price:number,paid=true)=>{
      const order=randomUUID()
      await f.runtime.query('BEGIN')
      try{
        await f.runtime.query("INSERT INTO orders(id,buyer_id,seller_id,order_type,total_amount,pickup_scheduled_at,pickup_schedule_timezone) VALUES($1,$2,$3,'online',$4,now()+interval '1 day','Asia/Manila')",[order,account.id,outlet,qty*price])
        await f.runtime.query('INSERT INTO order_items(id,order_id,product_id,quantity,unit_price,subtotal) VALUES($1,$2,$3,$4,$5,$6)',[randomUUID(),order,scenario.product,qty,price,qty*price])
        assert.equal((await f.runtime.query('SELECT bottles FROM member_activation WHERE user_id=$1',[account.id])).rows.length,1)
        if(paid)await f.runtime.query("UPDATE orders SET status='delivered',payment_status='paid',paid_at=now(),delivered_at=now() WHERE id=$1",[order])
        else {assert.equal((await progress()).bottles,1);await f.runtime.query('ROLLBACK');return}
        await f.runtime.query('COMMIT')
      }catch(e){await f.runtime.query('ROLLBACK');throw e}
    }
    if(branch){
      await assert.rejects(buy(1,memberPrice),/Invalid activation/)
      await buy(1,srp,false)
      assert.equal((await progress()).bottles,1)
      await buy(1,srp)
      assert.equal((await progress()).bottles,2)
      await assert.rejects(buy(9,srp),/activation purchases/)
      await buy(8,srp)
      assert.ok((await progress()).activated_at)
      assert.equal((await (await shop()).json()).products.find((p:{id:string})=>p.id===scenario.product)?.price,memberPrice)
      await buy(1,memberPrice)
      assert.equal((await progress()).bottles,10)
      const receipts=(await history())!.receipts
      assert.equal(receipts.length,4)
      assert.equal(receipts.reduce((sum,r)=>sum+r.stamps,0),10)
      assert.equal(receipts.find(r=>r.total===memberPrice)?.stamps,0)
      assert.equal(receipts.find(r=>r.stamps===8)?.progress,10)
    }else await assert.rejects(buy(1,srp),/company outlet/)
    actor=previousActor
    assert.equal(account.role,'reseller')
    assert.equal(account.status,'active')
    assert.ok(await require('bcryptjs').compare(body.password,account.password_hash))
    const financial=(await f.runtime.query('SELECT direct_referral_enabled, package_binary_enabled FROM registration_financials WHERE pin_id=$1',[pins[0].id])).rows
    assert.deepEqual(financial,[{direct_referral_enabled:false,package_binary_enabled:false}])
    const commissions=await f.runtime.query("SELECT id FROM commissions WHERE source_event_kind='registration' AND source_event_id=$1",[pins[0].id])
    assert.equal(commissions.rowCount,0)
    const stock=await prisma.inventory.findFirstOrThrow({where:{owner_id:outlet,product_id:scenario.product}})
    assert.equal(stock.quantity,1)
    assert.equal(stock.reserved_quantity,1)
    const cityWallet=require('../src/app/api/city/load/route')
    const adminWallet=require('../src/app/api/admin/load/route')
    const report=async(scope:string)=> (scope==='admin'?adminWallet:cityWallet).GET(new NextRequest(base+scope+'/load'))
    assert.equal((await report('admin')).status,403)
    assert.equal((await report('city')).status,branch?403:200)
    const balanceView=await cityWallet.GET(new NextRequest(base+'city/load?view=balance'))
    if(branch) assert.equal(balanceView.status,403)
    else assert.deepEqual(await balanceView.json(),{balance:0,rate:rate})
    if(!branch){
      const walk=require('../src/app/api/city/orders/reseller-orders/route')
      const scan=()=>walk.GET(new NextRequest(base+'city/orders/reseller-orders?member_id='+account.member_id))
      const balance=async()=>Number((await f.runtime.query('SELECT balance FROM city_load_balances WHERE city_id=$1',[outlet])).rows[0]?.balance??0)
      assert.equal((await scan()).status,409)
      const ticket=randomUUID()
      const requestLoad=async(id:string)=>(await f.runtime.query("SELECT request_city_load($1,$2,$3,'TEST12345') result",[outlet,id,rate])).rows[0].result
      const payment={action:'request',id:ticket,reference:'TEST-12345',amount:rate}
      assert.equal((await cityWallet.POST(post('city/load',{...payment,amount:-rate}))).status,400)
      assert.equal((await cityWallet.POST(post('city/load',payment))).status,200)
      assert.equal(await requestLoad(ticket),'recorded')
      actor={...actor,id:scenario.adminId,role:'admin'}
      const pin='432165'
      const hash=await require('bcryptjs').hash(pin,4)
      await f.owner.query('UPDATE users SET two_factor_enabled=true,two_factor_pin_hash=$2 WHERE id=$1',[scenario.adminId,hash])
      const decision={...payment,action:'approved',securityPin:pin}
      assert.notEqual((await adminWallet.POST(post('admin/load',{...decision,securityPin:'123456'}))).status,200)
      assert.equal((await adminWallet.POST(post('admin/load',{...decision,amount:rate*2}))).status,409)
      actor=previousActor
      assert.equal(await requestLoad(randomUUID()),'duplicate')
      assert.equal(await balance(),0)
      await assert.rejects(f.runtime.query("UPDATE city_load_balances SET balance=9999"),/permission denied/)
      await assert.rejects(f.runtime.query("DELETE FROM city_load_entries"),/permission denied/)
      const approve=(id:string)=>prisma.$queryRaw<{result:string}[]>`SELECT review_city_load(${id},${ticket}::uuid,'approved',${rate}::integer,'TEST12345') result`
      await assert.rejects(approve(outlet),/Invalid load review/)
      const decisions=await Promise.all([approve(scenario.adminId),approve(scenario.adminId)])
      assert.deepEqual(decisions.map(x=>x[0].result).sort(),['approved','reviewed'])
      assert.equal(await balance(),rate)
      await f.owner.query('BEGIN; SET LOCAL session_replication_role=replica')
      await f.owner.query('UPDATE inventory SET quantity=5 WHERE owner_id=$1 AND product_id=$2',[outlet,scenario.product])
      await f.owner.query('COMMIT')
      const proof=async()=>{const res=await scan(); const data=await res.json();assert.equal(res.status,200,data.error);return data.scan_proof}
      const sell=async(token:string,n:number,expected_load_rate=rate)=>walk.POST(post('city/orders/reseller-orders',{reseller_id:account.id,scan_proof:token,expected_load_rate,cash_received:srp*n,items:[{product_id:scenario.product,quantity:n}]}))
      const byName=(username:string)=>walk.GET(new NextRequest(base+'city/orders/reseller-orders?member_id='+account.member_id+'&username='+encodeURIComponent(username)))
      assert.equal((await byName('incorrect.name')).status,404)
      const token=(await (await byName(account.username)).json()).scan_proof
      assert.ok(token)
      // An interruption after a debit must restore both the proof and balance.
      const {consumeWalkInScanProof}=require('../src/app/lib/walkInScanProof')
      const {chargeCityLoad}=require('../src/app/lib/cityLoad')
      await assert.rejects(prisma.$transaction(async tx=>{
        await consumeWalkInScanProof(tx,token,outlet,account.id)
        await chargeCityLoad(tx,outlet,outlet,account.id,randomUUID(),token,1)
        throw Error('simulated interruption')
      }),/simulated interruption/)
      assert.equal(await balance(),rate)
      assert.equal((await progress()).bottles,1)
      assert.equal((await sell(token,1,rate+1)).status,409)
      assert.equal((await sell(token,2)).status,409)
      assert.equal(await balance(),rate)
      assert.equal((await progress()).bottles,1)
      const token2=await proof()
      const results=await Promise.all([sell(token,1),sell(token2,1)])
      assert.equal(results.filter(r=>r.ok).length,1,JSON.stringify(results.map(r=>r.status)))
      assert.equal((await sell(token,1)).ok,false)
      assert.equal(await balance(),0)
      assert.equal((await progress()).bottles,2)
      const cityData=await (await report('city')).json()
      assert.deepEqual(cityData.totals,{balance:0,credits:rate,spent:rate,pending:0})
      assert.equal(cityData.rows[0].progress,2)
      await assert.rejects(f.runtime.query("UPDATE orders SET status='cancelled' WHERE id=$1",[cityData.rows[0].order_id]))
      assert.equal(await balance(),0)
      assert.equal(cityData.rows[0].bottles,1)
      actor={...actor,id:scenario.adminId,role:'admin'}
      const adminData=await (await report('admin')).json()
      assert.equal(adminData.rows[0].amount,-rate)
      actor=previousActor
      const sales=await require('../src/app/api/city/reports/route').GET(new NextRequest(base+'city/reports?period=all'))
      const summary=await sales.json()
      assert.equal(summary.liquidation?.consumed_load,rate,summary.error)
      const dashboard=await require('../src/app/api/city/stats/route').GET(new NextRequest(base+'city/stats?period=all'))
      const stats=await dashboard.json()
      assert.equal(stats.stats?.orderProfit,20,stats.error)
      const second={...payment,id:randomUUID(),reference:'TEST98765',amount:rate*8}
      assert.equal((await cityWallet.POST(post('city/load',second))).status,200)
      actor={...actor,id:scenario.adminId,role:'admin'}
      assert.equal((await adminWallet.POST(post('admin/load',{...second,action:'approved',securityPin:pin}))).status,200)
      actor=previousActor
      const next=await proof()
      const over=await sell(next,8)
      assert.equal(over.status,409)
      assert.equal(await balance(),rate*8)
      await f.owner.query('BEGIN; SET LOCAL session_replication_role=replica')
      await f.owner.query('UPDATE inventory SET quantity=15 WHERE owner_id=$1 AND product_id=$2',[outlet,scenario.product])
      await f.owner.query('COMMIT')
      const terminal=await prisma.posTerminal.create({data:{owner_id:outlet,installation_id:randomUUID(),name:'Test POS',receipt_code:'ABC1234',receipt_sequence_next:2}})
      const shift=await prisma.posShift.create({data:{owner_id:outlet,terminal_id:terminal.id,opened_by_id:outlet,active_terminal_key:terminal.id}})
      const area=(await prisma.distributorProfile.findUniqueOrThrow({where:{user_id:outlet}})).coverage_area
      const loc=area.replace(/[^a-z0-9]/gi,'').slice(0,3).toUpperCase().padEnd(3,'X')
      const day=(await f.owner.query("SELECT to_char(now() AT TIME ZONE 'Asia/Manila','YYMMDD') d")).rows[0].d
      const payload={terminal_id:terminal.id,shift_id:shift.id,local_created_at:new Date().toISOString(),receipt_sequence:1,
        client_transaction_id:randomUUID(),receipt_number:'HRM-'+loc+'-ABC1234-'+day+'-000001',customer_type:'member',
        member_id:account.id,scan_proof:next,expected_load_rate:rate,payment_method:'cash',amount_received:srp*8,items:[{product_id:scenario.product,quantity:8}]}
      const pos=require('../src/app/api/city/pos/transactions/route')
      const finalize=()=>pos.POST(post('city/pos/transactions',payload))
      const completed=await finalize()
      assert.ok(completed.ok,(await completed.json()).error)
      assert.equal((await (await finalize()).json()).replayed,true)
      assert.equal((await progress()).bottles,10)
      assert.equal(await balance(),0)
      const regular=await sell(await proof(),1)
      const receipt=await regular.json()
      assert.equal(Number(receipt.order?.total_amount),memberPrice,receipt.error)
      assert.equal(await balance(),0)
      assert.equal((await progress()).bottles,10)
      actor=previousActor
      assert.equal((await f.runtime.query('SELECT delta FROM city_load_entries WHERE city_id=$1 ORDER BY id',[outlet])).rows.map(r=>r.delta).join(','),[rate,-rate,rate*8,-rate*8].join(','))
      assert.equal((await prisma.inventory.findFirstOrThrow({where:{owner_id:outlet,product_id:scenario.product}})).quantity,6)
    }
    assert.equal((await f.runtime.query('SELECT sponsor_id FROM binary_tree_nodes WHERE user_id=$1',[registration.data.reseller.id])).rows[0].sponsor_id,scenario.members[2])
    } finally {
      for (const key of Object.keys(require.cache)) if(key.startsWith(appRoot)) delete require.cache[key]
      globalThis.prisma=previous
      if(original) require.cache[auth]=original
      else delete require.cache[auth]
    }
  } finally {await prisma.$disconnect();await f.close()}
})
