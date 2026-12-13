import test from 'node:test'
import os from 'node:os'
import path from 'node:path'
import { createUnilevelDatabase } from './fixtures/unilevelFixture'
import { randomUUID, createHash } from 'node:crypto'
import fs from 'node:fs'
import { spawn } from 'node:child_process'
import { SignJWT } from 'jose'
import { hash } from 'bcryptjs'
import assert from 'node:assert/strict'
import { readIssuedRegistrationPinSnapshot } from '../src/app/lib/registrationPinSnapshot'
import { resolveRegistrationFulfillment } from '../src/app/lib/registrationFulfillment'
const out = path.join(os.tmpdir(), 'hiroma-registration-pricing-e2e')
const testOrigin = 'http://127.0.0.1:3005'
fs.mkdirSync(out, { recursive: true })
async function main(branch: boolean, substitute = false, bonuses?: { direct: boolean; binary: boolean }, retired = false, scent = false) {
  const expectedProfit=scent?(branch?83:1567):(branch?830:100)
  const fixture = await createUnilevelDatabase(
    process.env.HIROMA_REGISTRATION_E2E_DATABASE_URL!,
  )
  let app: ReturnType<typeof spawn> | undefined
  try {
    for (const name of [
      '20261202120000_add_separate_admin_access',
      '20261204090000_admin_change_approvals',
      '20261211120000_explicit_registration_pricing',
      '20261211121000_correct_referral_manila_date',
      '20261211130000_scope_registration_pricing_to_city',
      '20261211140000_align_branch_registration_customer_total',
      '20261211150000_equivalent_registration_fulfillment',
      '20261212010000_branch_sale_funded_stock',
      '20261213010000_registration_bonus_policy',
    ])
      await fixture.owner.query(
        fs.readFileSync(`prisma/migrations/${name}/migration.sql`, 'utf8'),
      )
    await fixture.owner.query('SELECT configure_financial_runtime_role($1)', [new URL(fixture.runtimeUrl).username])
    const scenario = await fixture.memberFixture(1, branch)
    const pkg = (
      await fixture.owner.query(
        'SELECT package_id FROM reseller_profiles WHERE user_id=$1',
        [scenario.members[0]],
      )
    ).rows[0].package_id
    const pin = randomUUID(),
      sale = randomUUID()
    await fixture.owner.query(
      'BEGIN; SET LOCAL session_replication_role=replica',
    )
    try {
      await fixture.owner.query(
        "UPDATE users SET username='qa.city',full_name='QA City' WHERE id=$1",
        [scenario.seller],
      )
      await fixture.owner.query(
        "UPDATE users SET username='hiroma',full_name='Hiroma' WHERE id=$1",
        [scenario.adminId],
      )
      await fixture.owner.query(
        "UPDATE users SET username='qa.sponsor',full_name='QA Sponsor' WHERE id=$1",
        [scenario.members[0]],
      )
      if (branch)
        await fixture.owner.query(
          'UPDATE products SET cost_price=100,branch_price=100 WHERE id=$1',
          [scenario.product],
        )
      await fixture.owner.query(
        'UPDATE packages SET price=660,pairing_bonus_value=400,registration_customer_price=2998,registration_product_value=1730 WHERE id=$1',
        [pkg],
      )
      await fixture.owner.query(
        'INSERT INTO package_products(id,package_id,product_id,quantity) VALUES($1,$2,$3,10)',
        [randomUUID(), pkg, scenario.product],
      )
      await fixture.owner.query(
        "INSERT INTO orders(id,buyer_id,seller_id,order_type,status,total_amount,financial_purpose,payment_status,paid_at,delivered_at,created_at,updated_at) VALUES($1,$2,$3,'online','delivered',1268,'pin_sale','paid',now(),now(),now(),now())",
        [sale, scenario.seller, scenario.adminId],
      )
      await fixture.owner.query(
        `INSERT INTO pins(id,pin_code,package_id,city_dist_id,generated_by,status,pin_type,funding_order_id,pin_allocation_snapshot,registration_package_name_snapshot,registration_customer_payment_snapshot,registration_reseller_value_snapshot,registration_acquisition_cost_snapshot,registration_acquisition_tier_snapshot,registration_direct_allocation_snapshot,registration_binary_allocation_snapshot,registration_points_snapshot,registration_product_line_count_snapshot,registration_units_snapshot)
    VALUES($1,UPPER($1),$2,$3,$4,'unused','registration',$5,${branch ? 1168 : 1268},'Starter',2998,${branch ? 1830 : 1730},${branch ? 1000 : 1630},'${branch ? 'branch' : 'city'}',300,200,400,1,10)`,
        [pin, pkg, scenario.seller, scenario.adminId, sale],
      )
      await fixture.owner.query(
        `INSERT INTO pin_registration_product_snapshots(id,pin_id,product_id,quantity,srp_snapshot,reseller_price_snapshot,unit_acquisition_cost_snapshot,customer_line_total_snapshot,outlet_line_total_snapshot) VALUES($1,$2,$3,10,249,183,${branch ? 100 : 163},2998,${branch ? 1830 : 1730})`,
        [randomUUID(), pin, scenario.product],
      )
      if (branch) {
        const transfer = randomUUID()
        await fixture.owner.query(
          "INSERT INTO pin_transfers(id,reference_number,admin_id,recipient_id,initiated_by_actor_id,package_id,pin_type,quantity,unit_allocation,reference_value,sale_value,status,received_at,received_by_actor_id,updated_at) VALUES($1::uuid,$1::text,$2::text,$3::text,$2::uuid,$4,'registration',1,1168,1168,0,'received',now(),$3::uuid,now())",
          [transfer, scenario.adminId, scenario.seller, pkg],
        )
        await fixture.owner.query(
          'UPDATE pins SET funding_order_id=NULL,funding_pin_transfer_id=$2 WHERE id=$1',
          [pin, transfer],
        )
      }
      await fixture.owner.query('COMMIT')
    } catch (e) {
      await fixture.owner.query('ROLLBACK')
      throw e
    }
    async function scheduleBonusPolicy(direct: boolean, binary: boolean) {
      await fixture.owner.query('BEGIN')
      try {
        const { rows: [policy] } = await fixture.owner.query(
          `INSERT INTO registration_bonus_policies(direct_referral_enabled,package_binary_enabled,effective_at,created_by,reason)
           VALUES($1,$2,date_trunc('milliseconds',transaction_timestamp())+interval '1 millisecond',$3,'Approved isolated registration policy') RETURNING id,effective_at`,
          [direct, binary, scenario.adminId])
        await fixture.owner.query(`INSERT INTO audit_logs(id,user_id,activity_type,category,description,status,metadata)
          VALUES($1,$2,'registration_bonus_policy_scheduled','commission','Isolated policy audit','completed',$3::jsonb)`,
          [randomUUID(), scenario.adminId, JSON.stringify({ policy_id: policy.id, direct_referral_enabled: direct,
            package_binary_enabled: binary, effective_at: policy.effective_at.toISOString() })])
        await fixture.owner.query('COMMIT')
      } catch (error) { await fixture.owner.query('ROLLBACK'); throw error }
    }
    // The PIN already exists: policy applies at registration, not issue time.
    if (bonuses) await scheduleBonusPolicy(bonuses.direct, bonuses.binary)
    if (!branch) await scenario.stock(20)
    await fixture.owner.query(
      'BEGIN; SET LOCAL session_replication_role=replica',
    )
    await fixture.owner.query(
      'INSERT INTO inventory(id,owner_id,product_id,quantity,reserved_quantity,updated_at) VALUES($1,$2,$3,20,0,now()) ON CONFLICT(owner_id,product_id) DO UPDATE SET quantity=20,reserved_quantity=0',
      [randomUUID(), scenario.seller, scenario.product],
    )
    await fixture.owner.query('COMMIT')
    const replacement = randomUUID()
    if (substitute) {
      await fixture.owner.query('BEGIN; SET LOCAL session_replication_role=replica')
      await fixture.owner.query("INSERT INTO products(id,name,type,price,cost_price,reseller_price,city_price,branch_price,pu_value) SELECT $1,'Updated assorted scent',type,price,cost_price,reseller_price,city_price,branch_price,pu_value FROM products WHERE id=$2", [replacement, scenario.product])
      await fixture.owner.query('UPDATE package_products SET quantity=5 WHERE package_id=$1 AND product_id=$2', [pkg, scenario.product])
      await fixture.owner.query('INSERT INTO package_products(id,package_id,product_id,quantity) VALUES($1,$2,$3,5)', [randomUUID(), pkg, replacement])
      await fixture.owner.query('INSERT INTO inventory(id,owner_id,product_id,quantity,reserved_quantity,updated_at) VALUES($1,$2,$3,20,0,now())', [randomUUID(), scenario.seller, replacement])
      await fixture.owner.query('COMMIT')
    }
    if(scent){
      await fixture.owner.query('BEGIN; SET LOCAL session_replication_role=replica')
      await fixture.owner.query('UPDATE pins SET registration_units_snapshot=1,registration_acquisition_cost_snapshot=$2 WHERE id=$1',[pin,branch?100:163])
      await fixture.owner.query('UPDATE pin_registration_product_snapshots SET quantity=1 WHERE pin_id=$1',[pin])
      if(branch){
        await fixture.owner.query('UPDATE pins SET registration_reseller_value_snapshot=183,pin_allocation_snapshot=2815 WHERE id=$1',[pin])
        await fixture.owner.query('UPDATE pin_registration_product_snapshots SET outlet_line_total_snapshot=183 WHERE pin_id=$1',[pin])
        await fixture.owner.query('UPDATE pin_transfers SET unit_allocation=2815,reference_value=2815 WHERE id=(SELECT funding_pin_transfer_id FROM pins WHERE id=$1)',[pin])
      }

      await fixture.owner.query('UPDATE package_products SET quantity=1 WHERE package_id=$1',[pkg])
      await fixture.owner.query("INSERT INTO products(id,name,type,price,cost_price,reseller_price,city_price,branch_price,pu_value,binary_eligible) SELECT $1,'Customer choice',type,price,cost_price,reseller_price,city_price,branch_price,pu_value,true FROM products WHERE id=$2",[replacement,scenario.product])
      await fixture.owner.query('INSERT INTO inventory(id,owner_id,product_id,quantity,reserved_quantity,updated_at) VALUES($1,$2,$3,2,1,now())',[randomUUID(),scenario.seller,replacement])
      await fixture.owner.query('UPDATE inventory SET quantity=0 WHERE owner_id=$1 AND product_id=$2',[scenario.seller,scenario.product])
      await fixture.owner.query('COMMIT')
    }
    if (retired) {
      await fixture.owner.query(fs.readFileSync('prisma/migrations/20261213020000_retire_recruitment_compensation/migration.sql','utf8'))
      await fixture.owner.query('SELECT configure_financial_runtime_role($1)', [new URL(fixture.runtimeUrl).username])
      bonuses={direct:false,binary:false}
    }
    const secret = 'registration-local-test-only-signing-secret-2026'
    await fixture.owner.query(fs.readFileSync('prisma/migrations/20261213030000_registration_scent_selection/migration.sql','utf8'))
    await fixture.owner.query('SELECT configure_financial_runtime_role($1)',[new URL(fixture.runtimeUrl).username])
    if(scent)await fixture.owner.query('INSERT INTO registration_scent_options(package_id,product_id) VALUES($1,$2)',[pkg,replacement])
    const env = {
      ...process.env,
      DATABASE_URL: fixture.runtimeUrl,
      JWT_SECRET: secret,
      FINANCIAL_OPERATION_HASH_SECRET: secret,
      IDENTITY_HASH_SECRET: secret,
      SEMAPHORE_API_KEY: '',
      RESEND_API_KEY: '',
    }
    // The application build already passed; only test-fixture setup changed.
    assert.ok(fs.existsSync('.next/BUILD_ID'), 'Run a production build first')
    const log = fs.openSync(out + '/server.log', 'w')
    app = spawn(
      process.execPath,
      ['node_modules/next/dist/bin/next', 'start', '--hostname', '127.0.0.1', '--port', '3005'],
      {
        cwd: process.cwd(),
        env,
        stdio: ['ignore', log, log],
        windowsHide: true,
      },
    )
    fs.closeSync(log)
    let lastProbe = 'No response'
    let ready = false
    for (let i = 0; i < 150; i++) {
      if (app.exitCode !== null) { lastProbe = `Server exited with code ${app.exitCode}`; break }
      try {
        const r = await fetch(testOrigin + '/login/member', { redirect: 'manual', signal: AbortSignal.timeout(2000) })
        lastProbe = `HTTP ${r.status}`
        await r.body?.cancel()
        if (r.ok) { ready = true; break }
      } catch (error) { lastProbe = error instanceof Error ? error.message : 'Connection failed' }
      await new Promise((r) => setTimeout(r, 300))
    }
    if (!ready) {
      const diagnostic = fs.readFileSync(out + '/server.log', 'utf8').slice(-5000)
        .replace(/postgres(?:ql)?:\/\/[^\s"']+/gi, '[REDACTED_DATABASE_URL]')
      throw Error(`Test server did not become ready (${lastProbe}).\n${diagnostic}`)
    }
    const token = await new SignJWT({
      id: scenario.seller,
      username: 'qa.city',
      full_name: 'QA City',
      role: 'city',
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(new TextEncoder().encode(secret))
    const headers = {
      'Content-Type': 'application/json',
      Cookie: `hiroma_token=${token}`,
    }
    const request = async (url: string, body?: object, method?: string) => {
      const r = await fetch(testOrigin + url, {
        method: method || (body ? 'POST' : 'GET'),
        headers,
        ...(body ? { body: JSON.stringify(body) } : {}),
      })
      let data
      try {
        data = await r.json()
      } catch {
        throw Error(`Non-JSON response ${r.status} on ${url}`)
      }
      return { status: r.status, data }
    }
    if (branch && !substitute && !scent) {
      const transfer = randomUUID()
      const incomingProducts: string[] = []
      // Fresh Branch: the registration SKU is unavailable until this receipt.
      await fixture.owner.query('BEGIN; SET LOCAL session_replication_role=replica')
      await fixture.owner.query('UPDATE inventory SET quantity=0,reserved_quantity=0 WHERE owner_id=$1 AND product_id=$2', [scenario.seller, scenario.product])
      await fixture.owner.query('COMMIT')
      await fixture.runtime.query("INSERT INTO inventory_transfers(id,reference_number,admin_id,recipient_id,dispatched_by_actor_id,reference_value,updated_at) VALUES($1::uuid,$1::text,$2::text,$3::text,$2::uuid,11000,now())", [transfer, scenario.adminId, scenario.seller])
      for (let i = 0; i < 10; i++) {
        const productId = i === 0 ? scenario.product : randomUUID()
        incomingProducts.push(productId)
        if (i > 0) await fixture.owner.query("INSERT INTO products(id,name,type,price,cost_price,reseller_price,city_price,branch_price,pu_value,binary_eligible) SELECT $1,'Receiving scent '||$2::text,type,price,cost_price,reseller_price,city_price,branch_price,pu_value,binary_eligible FROM products WHERE id=$3", [productId, i, scenario.product])
        await fixture.runtime.query(`INSERT INTO inventory_movements(id,transfer_id,admin_id,recipient_id,product_id,quantity,unit_cost,unit_price,reference_value,sale_value,admin_profit,is_sale,admin_stock_before,admin_stock_after,recipient_stock_before,recipient_stock_after)
          VALUES($1,$2,$3,$4,$5,11,100,100,1100,0,0,false,1000,989,0,0)`, [randomUUID(), transfer, scenario.adminId, scenario.seller, productId])
      }
      assert.equal((await fixture.runtime.query('SELECT count(*)::int n FROM product_binary_funding_lots')).rows[0].n, 0)
      const received = await request(`/api/inventory/transfers/${transfer}`, { action: 'received_full' }, 'PATCH')
      assert.equal(received.status, 200, JSON.stringify(received))
      const incoming = await fixture.runtime.query('SELECT quantity FROM inventory WHERE owner_id=$1 AND product_id=ANY($2::text[])', [scenario.seller, incomingProducts])
      assert.equal(incoming.rows.length, 10)
      assert.ok(incoming.rows.every(row => row.quantity === 11))
      assert.equal((await fixture.runtime.query('SELECT count(*)::int n FROM product_binary_funding_lots')).rows[0].n, 0)
      const repeated = await request(`/api/inventory/transfers/${transfer}`, { action: 'received_full' }, 'PATCH')
      assert.equal(repeated.status, 409)
      assert.equal((await fixture.runtime.query('SELECT sum(quantity)::int units FROM inventory WHERE owner_id=$1 AND product_id=ANY($2::text[])', [scenario.seller, incomingProducts])).rows[0].units, 110)
    }
    const catalog = await request('/api/city/packages')
    assert.equal(catalog.status, 200, JSON.stringify(catalog))
    assert.equal(
      catalog.data.packages.find((p: { id: string }) => p.id === pkg).price,
      branch ? (scent ? 2815 : 1168) : 1268,
    )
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
    if(!scent){
    // Reserved stock must be explained as unavailable, with actionable details.
    await fixture.owner.query('BEGIN; SET LOCAL session_replication_role=replica')
    await fixture.owner.query('UPDATE inventory SET reserved_quantity=quantity WHERE owner_id=$1 AND product_id=$2', [scenario.seller, scenario.product])
    await fixture.owner.query('COMMIT')
    const shortage = await request('/api/city/pins/verify', { pin_code: pin })
    assert.equal(shortage.status, 400)
    assert.equal(shortage.data.code, 'REGISTRATION_STOCK_SHORTAGE')
    assert.equal(shortage.data.title, 'Not enough stock to continue')
    assert.match(shortage.data.error, /same PIN/)
    assert.equal(shortage.data.shortages[0].available, 0)
    assert.equal(shortage.data.shortages[0].required, substitute ? 5 : 10)
    assert.equal(shortage.data.shortages[0].missing, substitute ? 5 : 10)
    await fixture.owner.query('BEGIN; SET LOCAL session_replication_role=replica')
    await fixture.owner.query('UPDATE inventory SET reserved_quantity=0 WHERE owner_id=$1 AND product_id=$2', [scenario.seller, scenario.product])
    await fixture.owner.query('COMMIT')
    }
    const verify = await request('/api/city/pins/verify', { pin_code: pin })
    assert.equal(verify.status, 200, JSON.stringify(verify))
    assert.equal(verify.data.pin.package.customer_payment, 2998)
    assert.equal(verify.data.pin.package.products.length, substitute ? 2 : 1)
    if (substitute) {
      const issuedRow = (await fixture.owner.query(`SELECT p.*, (SELECT jsonb_agg(s) FROM pin_registration_product_snapshots s WHERE s.pin_id=p.id) AS registration_product_snapshots FROM pins p WHERE p.id=$1`, [pin])).rows[0]
      const currentRows = (await fixture.owner.query('SELECT pp.product_id,pp.quantity,to_jsonb(pr) AS product FROM package_products pp JOIN products pr ON pr.id=pp.product_id WHERE pp.package_id=$1', [pkg])).rows
      const candidate = resolveRegistrationFulfillment(readIssuedRegistrationPinSnapshot(issuedRow), currentRows)
      const insert = (snapshot: unknown) => fixture.runtime.query('INSERT INTO registration_pin_fulfillments(pin_id,owner_id,actor_id,snapshot) VALUES($1,$2,$2,$3::jsonb)', [pin, scenario.seller, JSON.stringify(snapshot)])
      // An economically balanced but stale/wrong SKU must still fail at the DB boundary.
      const stale = structuredClone(candidate)
      stale.products[1].product_id = randomUUID()
      await assert.rejects(insert(stale), /Package changed/)
      // A valid substitution cannot be committed independently of registration.
      await assert.rejects(insert(candidate), /completed registration/)
      assert.equal((await fixture.runtime.query('SELECT count(*)::int AS n FROM registration_pin_fulfillments WHERE pin_id=$1', [pin])).rows[0].n, 0)
    }
    assert.equal(
      verify.data.pin.package.registration_profit,
      expectedProfit,
    )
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
      pin_id: pin,
      ...(scent?{selected_product_id:replacement}:{}),
      referrer_username: 'qa.sponsor',
      actual_parent_node_id: scenario.members[0],
      actual_position: 'left',
      identity_confirmation: null,
      pos_intake_id: null,
    }
    const dashboardBefore = await request('/api/city/stats')
    assert.equal(dashboardBefore.status, 200, JSON.stringify(dashboardBefore))
    const invalid = await request('/api/city/resellers', {
      ...body,
      identity_document_number: '123',
    })
    assert.equal(invalid.status, 400, JSON.stringify(invalid))
    if(scent){
      const issuedRow=(await fixture.owner.query(`SELECT p.*,(SELECT jsonb_agg(s) FROM pin_registration_product_snapshots s WHERE s.pin_id=p.id) AS registration_product_snapshots FROM pins p WHERE p.id=$1`,[pin])).rows[0]
      const row=(await fixture.owner.query('SELECT to_jsonb(pr) AS product FROM products pr WHERE id=$1',[replacement])).rows[0]
      const candidate=resolveRegistrationFulfillment(readIssuedRegistrationPinSnapshot(issuedRow),[{product_id:replacement,quantity:1,product:row.product}])
      const insert=(snapshot:unknown)=>fixture.runtime.query('INSERT INTO registration_pin_fulfillments(pin_id,owner_id,actor_id,snapshot) VALUES($1,$2,$2,$3::jsonb)',[pin,scenario.seller,JSON.stringify(snapshot)])
      const wrong=structuredClone(candidate);wrong.products[0].product_id=scenario.product
      await assert.rejects(insert(wrong),/Package changed/)
      await assert.rejects(insert(candidate),/completed registration/)
      assert.equal(verify.data.pin.scent_selection_required,true)
      assert.deepEqual(verify.data.pin.scent_choices.map((p:{id:string})=>p.id),[replacement])
      assert.equal(verify.data.pin.scent_choices[0].available,1)
      for(const invalidChoice of [undefined,scenario.product,randomUUID(),[replacement]]){
        const rejected=await request('/api/city/resellers',{...body,selected_product_id:invalidChoice})
        assert.equal(rejected.status,409,JSON.stringify(rejected))
      }
      assert.equal((await fixture.runtime.query('SELECT count(*)::int n FROM users WHERE username=$1',[body.username])).rows[0].n,0)
      await fixture.owner.query('BEGIN; SET LOCAL session_replication_role=replica')
      await fixture.owner.query('UPDATE inventory SET reserved_quantity=quantity WHERE owner_id=$1 AND product_id=$2',[scenario.seller,replacement])
      await fixture.owner.query('COMMIT')
      assert.equal((await request('/api/city/resellers',body)).status,409)
      await fixture.owner.query('BEGIN; SET LOCAL session_replication_role=replica')
      await fixture.owner.query('UPDATE inventory SET reserved_quantity=1 WHERE owner_id=$1 AND product_id=$2',[scenario.seller,replacement])
      await fixture.owner.query('COMMIT')
    }
    const walletsBefore = (await fixture.runtime.query('SELECT user_id,balance,reserved_balance,total_earned,total_withdrawn FROM wallets ORDER BY user_id')).rows
    const registration = await request('/api/city/resellers', body)
    console.log(
      'Actual registration HTTP',
      registration.status,
      registration.data.error || registration.data.operation_reference,
    )
    fs.writeFileSync(
      out + '/result.json',
      JSON.stringify(
        {
          registration,
          invalid: { status: invalid.status, error: invalid.data.error },
        },
        null,
        2,
      ),
    )
    assert.equal(registration.status, 200, JSON.stringify(registration))
    assert.equal(registration.data.success, true)
    assert.equal(registration.data.package.total_price, 2998)
    assert.equal(registration.data.package.pin_price, branch ? (scent ? 2815 : 1168) : 1268)
    assert.equal(
      registration.data.package.registration_profit,
      expectedProfit,
    )
    // Re-enabling must not retroactively pay a registration completed OFF.
    if (!retired && bonuses && (!bonuses.direct || !bonuses.binary)) await scheduleBonusPolicy(true, true)
    const repeat = await request('/api/city/resellers', body)
    assert.equal(repeat.status, 200)
    assert.equal(
      repeat.data.operation_reference,
      registration.data.operation_reference,
    )
    const recovered = await request(
      '/api/city/financial-operations?kind=registration&source_id=' + pin,
    )
    assert.equal(recovered.data.state, 'completed')
    const decision = (await fixture.runtime.query(`SELECT id,bonus_policy_id,direct_referral_enabled,package_binary_enabled,
      direct_referral_allocation,binary_commission_allocation FROM registration_financials WHERE pin_id=$1`, [pin])).rows[0]
    assert.equal(decision.direct_referral_enabled, bonuses?.direct ?? true)
    assert.equal(decision.package_binary_enabled, bonuses?.binary ?? true)
    const evidence = (await fixture.runtime.query(`SELECT
      (SELECT count(*)::int FROM direct_referral_settlement_events WHERE registration_financial_id=$1::uuid) direct_events,
      (SELECT count(*)::int FROM binary_settlement_events WHERE source_kind='registration' AND source_event_id=$2) binary_events,
      (SELECT count(*)::int FROM binary_reserve_lots WHERE registration_financial_id=$1::uuid) reserves`, [decision.id, pin])).rows[0]
    assert.equal(evidence.direct_events, bonuses?.direct === false ? 0 : 1)
    assert.equal(evidence.binary_events, bonuses?.binary === false ? 0 : 1)
    assert.equal(evidence.reserves, bonuses?.binary === false ? 0 : 1)
    if (bonuses) {
      if (!bonuses.direct && !bonuses.binary) {
        const existingWallets = (await fixture.runtime.query('SELECT user_id,balance,reserved_balance,total_earned,total_withdrawn FROM wallets WHERE user_id=ANY($1::text[]) ORDER BY user_id',[walletsBefore.map(w=>w.user_id)])).rows
        assert.deepEqual(existingWallets,walletsBefore,'OFF registration cannot change previously earned balances')
      }
      const retained = (await fixture.runtime.query('SELECT * FROM registration_bonus_retentions WHERE registration_financial_id=$1', [decision.id])).rows[0]
      if(retired) assert.equal(retained.retirement_version,'product-only-registration-v1')
      assert.equal(Number(retained.direct_amount), bonuses.direct ? 0 : Number(decision.direct_referral_allocation))
      assert.equal(Number(retained.binary_amount), bonuses.binary ? 0 : Number(decision.binary_commission_allocation))
      assert.equal((await fixture.runtime.query(`SELECT count(*)::int n FROM commissions WHERE source_event_kind='registration'
        AND source_event_id=$1 AND type='direct_referral'`, [pin])).rows[0].n, bonuses.direct ? 1 : 0)
      assert.equal((await fixture.runtime.query('SELECT sponsor_id FROM binary_tree_nodes WHERE user_id=$1', [registration.data.reseller.id])).rows[0].sponsor_id, scenario.members[0])
      await assert.rejects(fixture.runtime.query('UPDATE registration_financials SET direct_referral_enabled=true WHERE id=$1', [decision.id]))
      await assert.rejects(fixture.runtime.query('UPDATE registration_bonus_retentions SET direct_amount=0 WHERE registration_financial_id=$1', [decision.id]))
      if (!bonuses.direct) await assert.rejects(fixture.runtime.query(`INSERT INTO commissions(id,event_key,source_event_kind,source_event_id,rule_version,user_id,type,amount,source_user_id)
        VALUES($1::text,$1::text,'registration',$2,'registration-direct-v1',$3,'direct_referral',1,$4)`, [randomUUID(),pin,scenario.members[0],registration.data.reseller.id]), /disabled/)
      if (!bonuses.binary) await assert.rejects(fixture.runtime.query(`INSERT INTO binary_settlement_events(id,source_kind,source_event_id,source_user_id,parent_node_id,source_leg,source_points)
        VALUES($1,'registration',$2,$3,$4,'left',1)`, [randomUUID(),pin,registration.data.reseller.id,scenario.members[0]]), /disabled/)
    }
    const state = (
      await fixture.owner.query(
        'SELECT p.status::text,p.used_by,(SELECT COUNT(*)::int FROM users WHERE username=$2) accounts,(SELECT quantity FROM inventory WHERE owner_id=$3 AND product_id=$4) stock FROM pins p WHERE p.id=$1',
        [pin, body.username, scenario.seller, scenario.product],
      )
    ).rows[0]
    assert.equal(state.status, 'used')
    assert.equal(state.accounts, 1)
    assert.equal(state.stock, scent ? 0 : branch && !substitute ? 1 : substitute ? 15 : 10)
    if(scent){
      assert.equal((await fixture.owner.query('SELECT quantity FROM inventory WHERE owner_id=$1 AND product_id=$2',[scenario.seller,replacement])).rows[0].quantity,1)
      const actual=(await fixture.runtime.query('SELECT snapshot FROM registration_pin_fulfillments WHERE pin_id=$1',[pin])).rows[0].snapshot
      assert.equal(actual.products.length,1);assert.equal(actual.products[0].product_id,replacement);assert.equal(actual.products[0].quantity,1)
      await assert.rejects(fixture.runtime.query('DELETE FROM registration_pin_fulfillments WHERE pin_id=$1',[pin]))
      assert.equal((await request('/api/city/resellers',{...body,selected_product_id:scenario.product})).status,409)
    }
    if (substitute) {
      assert.equal((await fixture.owner.query('SELECT quantity FROM inventory WHERE owner_id=$1 AND product_id=$2', [scenario.seller, replacement])).rows[0].quantity, 15)
      const fulfillment = await fixture.runtime.query('SELECT snapshot FROM registration_pin_fulfillments WHERE pin_id=$1', [pin])
      assert.equal(fulfillment.rows[0].snapshot.products.length, 2)
      assert.equal((await fixture.owner.query('SELECT count(*)::int AS n FROM pin_registration_product_snapshots WHERE pin_id=$1', [pin])).rows[0].n, 1)
      await assert.rejects(fixture.runtime.query('UPDATE registration_pin_fulfillments SET snapshot=snapshot WHERE pin_id=$1', [pin]))
      await assert.rejects(fixture.runtime.query('DELETE FROM registration_pin_fulfillments WHERE pin_id=$1', [pin]))
    }
    if (branch)
      await assert.rejects(
        fixture.runtime.query(
          `INSERT INTO pin_registration_product_snapshots(id,pin_id,product_id,quantity,srp_snapshot,reseller_price_snapshot,unit_acquisition_cost_snapshot,customer_line_total_snapshot,outlet_line_total_snapshot) VALUES($1,$2,$3,10,249,183,100,2998,1730)`,
          [randomUUID(), pin, scenario.product],
        ),
        /City discounts cannot apply/,
      )
    const ledger = (
      await fixture.owner.query(
        'SELECT customer_payment,reseller_value,product_acquisition_cost,pin_allocation,registration_profit FROM registration_financials WHERE pin_id=$1',
        [pin],
      )
    ).rows[0]
    assert.equal(Number(ledger.customer_payment), 2998)
    assert.equal(Number(ledger.reseller_value), branch ? (scent ? 183 : 1830) : 1730)
    assert.equal(Number(ledger.registration_profit), expectedProfit)
    const dashboard = await request('/api/city/stats')
    assert.equal(dashboard.status, 200, JSON.stringify(dashboard))
    assert.equal(
      dashboard.data.stats.registrationProductProfit -
        dashboardBefore.data.stats.registrationProductProfit,
      expectedProfit,
    )
    if (branch)
      assert.equal(
        dashboard.data.stats.branchRegistrationCompanyGrossMargin -
          dashboardBefore.data.stats.branchRegistrationCompanyGrossMargin,
        scent ? 2898 : 1998,
      )
    const welcomeRoute = '/api/city/resellers/send-welcome-sms'
    const mismatchedSms = await request(welcomeRoute, { reseller_id: registration.data.reseller.id, temporary_password: 'wrong-fixture-password' })
    assert.equal(mismatchedSms.status, 409, JSON.stringify(mismatchedSms))
    // Test env has no provider key: verify the real hash/claim path without sending any SMS.
    const welcomeSms = await request(welcomeRoute, { reseller_id: registration.data.reseller.id, temporary_password: body.password })
    assert.equal(welcomeSms.status, 502, JSON.stringify(welcomeSms))
    assert.equal((await request(welcomeRoute, { reseller_id: registration.data.reseller.id, temporary_password: body.password })).status, 409)
    assert.equal((await fixture.runtime.query('SELECT count(*)::int n FROM password_reset_tokens WHERE user_id=$1', [registration.data.reseller.id])).rows[0].n, 0)
    const login = await request('/api/auth/login', {
      username: body.username,
      password: body.password,
      portal: 'member',
    })
    assert.equal(login.status, 200, JSON.stringify(login))
    const resetToken = randomUUID() + randomUUID()
    await fixture.runtime.query('INSERT INTO password_reset_tokens(id,user_id,token_hash,expires_at,requested_by) VALUES($1,$2,$3,now()+interval \'30 minutes\',$4)', [randomUUID(), registration.data.reseller.id, createHash('sha256').update(resetToken).digest('hex'), scenario.adminId])
    const resetPage = await fetch(testOrigin + '/reset-password?token=' + encodeURIComponent(resetToken), { redirect: 'manual' })
    assert.equal(resetPage.status, 200, 'A reset link must open without a signed-in session')
    assert.equal(resetPage.headers.get('referrer-policy'), 'no-referrer')
    await resetPage.body?.cancel()
    const resetPassword = async (token: string, password: string) => {
      const response = await fetch(testOrigin + '/api/auth/password-reset', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, password }) })
      await response.body?.cancel()
      return response.status
    }
    const newPassword = 'new-local-only-password-2026'
    assert.equal(await resetPassword('invalid-local-token', newPassword), 400)
    const expiredToken = randomUUID() + randomUUID()
    await fixture.runtime.query('INSERT INTO password_reset_tokens(id,user_id,token_hash,expires_at,requested_by) VALUES($1,$2,$3,now()-interval \'1 minute\',$4)', [randomUUID(), registration.data.reseller.id, createHash('sha256').update(expiredToken).digest('hex'), scenario.adminId])
    assert.equal(await resetPassword(expiredToken, newPassword), 400)
    assert.equal(await resetPassword(resetToken, newPassword), 200)
    assert.equal(await resetPassword(resetToken, newPassword), 400, 'Used reset links cannot be replayed')
    const afterReset = await request('/api/auth/login', { username: body.username, password: newPassword, portal: 'member' })
    assert.equal(afterReset.status, 200)
    const flags = (await fixture.runtime.query('SELECT password_change_required,password_is_temporary,password_changed_at IS NOT NULL AS changed FROM users WHERE id=$1', [registration.data.reseller.id])).rows[0]
    assert.deepEqual(flags, { password_change_required: false, password_is_temporary: false, changed: true })
    if (retired || (bonuses?.direct && bonuses.binary)) {
      const endpoint = testOrigin + '/api/admin/settings/registration-bonuses'
      const denied = await fetch(endpoint, { headers })
      assert.equal(denied.status,403)
      await denied.body?.cancel()
      await fixture.owner.query('UPDATE users SET two_factor_enabled=true,two_factor_pin_hash=$2 WHERE id=$1',[scenario.adminId,await hash('123456',4)])
      const ownerToken = await new SignJWT({id:scenario.adminId,role:'admin',username:'hiroma',full_name:'Fixture Owner'})
        .setProtectedHeader({alg:'HS256'}).setIssuedAt().setExpirationTime('1h').sign(new TextEncoder().encode(secret))
      // NextURL canonicalizes loopback hosts to localhost in this Next version.
      const ownerHeaders = { 'Content-Type':'application/json', Cookie:`hiroma_token=${ownerToken}`, Origin:'http://localhost:3005' }
      const getPolicy = await fetch(endpoint,{headers:ownerHeaders})
      assert.equal(getPolicy.status,retired?200:503)
      const policy = await getPolicy.json()
      const scheduled = {direct_referral_enabled:false,package_binary_enabled:false,apply_to_unused_pins:true,
        expected_latest_id:null,effective_at:new Date(Date.now()+300_000).toISOString(),reason:'Approved HTTP owner policy test',securityPin:'123456'}
      const invalidOrigin = await fetch(endpoint,{method:'PATCH',headers:{...ownerHeaders,Origin:'https://attacker.example'},body:JSON.stringify(scheduled)})
      assert.equal(invalidOrigin.status,410)
      await invalidOrigin.body?.cancel()
      const saved = await fetch(endpoint,{method:'PATCH',headers:ownerHeaders,body:JSON.stringify(scheduled)})
      const savedPolicy = await saved.json()
      assert.equal(saved.status,410,JSON.stringify(savedPolicy))
      const staleSave = await fetch(endpoint,{method:'PATCH',headers:ownerHeaders,body:JSON.stringify(scheduled)})
      assert.equal(staleSave.status,410)
      await staleSave.body?.cancel()
      const refreshed = await (await fetch(endpoint,{headers:ownerHeaders})).json()
      if(retired){
        assert.equal(refreshed.direct_referral_enabled,false)
        assert.equal(refreshed.package_binary_enabled,false)
        assert.equal(refreshed.pu_per_leg,1)
        const available=await request('/api/city/packages')
        assert.equal(available.data.packages.length,1)
        assert.equal(available.data.packages[0].id,pkg)
        assert.equal((await request('/api/city/pins/verify-upgrade',{pin_code:'fixture',reseller_id:registration.data.reseller.id,target_package_id:pkg})).status,410)
        const upgrade=await request('/api/city/resellers/upgrade',{reseller_id:registration.data.reseller.id,new_pin_id:randomUUID(),target_package_id:pkg},'PATCH')
        assert.equal(upgrade.status,410)
        const createTier=await fetch(testOrigin+'/api/admin/packages',{method:'POST',headers:ownerHeaders,body:JSON.stringify({name:'Gold'})})
        assert.equal(createTier.status,410)
        await createTier.body?.cancel()
        const scentsUrl=testOrigin+`/api/admin/packages/${pkg}/scents`
        const adminScents=await fetch(scentsUrl,{headers:ownerHeaders})
        assert.equal(adminScents.status,200);await adminScents.body?.cancel()
        const updateScents=await fetch(scentsUrl,{method:'PUT',headers:ownerHeaders,body:JSON.stringify({product_ids:scent?[replacement]:[]})})
        assert.equal(updateScents.status,200,await updateScents.text())
        assert.equal((await request(`/api/admin/packages/${pkg}/scents`)).status,403)

      }
    }
    console.log('PASS: new member login successful')
    console.log(
      'PASS: account created once, PIN used once, stock deducted once, identical retry and receipt recovery passed.',
    )
    fs.writeFileSync(
      out + '/verified-state.json',
      JSON.stringify(state, null, 2),
    )
  } finally {
    if (app) {
      const server = app
      // Next.js drains active keep-alive connections on SIGTERM. Do not drop
      // this scenario's database or start another server until it has exited.
      await new Promise<void>((resolve) => {
        if (server.exitCode !== null || server.signalCode !== null) { resolve(); return }
        const force = setTimeout(() => server.kill('SIGKILL'), 10000)
        server.once('exit', () => { clearTimeout(force); resolve() })
        server.kill()
      })
    }
    await fixture.close()
  }
}
test(
  'City and Branch HTTP registration preserves exact pricing, stock, ledger, retry and login',
  { skip: !process.env.HIROMA_REGISTRATION_E2E_DATABASE_URL, timeout: 300000 },
  async () => {
    if(!process.env.HIROMA_SCENT_ONLY){
    await main(false)
    await main(true)
    await main(false, true)
    await main(true, true)
    await main(false, false, { direct: false, binary: false })
    await main(true, false, { direct: false, binary: false })
    await main(false, false, { direct: false, binary: true })
    await main(false, false, { direct: true, binary: false })
    await main(false, false, { direct: true, binary: true })
    await main(false, false, undefined, true)
    await main(true, false, undefined, true)
    await main(false, true, undefined, true)
    }
    await main(false,false,undefined,true,true)
    await main(true,false,undefined,true,true)
  },
)
