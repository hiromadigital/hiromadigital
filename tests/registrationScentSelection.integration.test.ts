import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createUnilevelDatabase} from './fixtures/unilevelFixture'
test('scent-selection migration rolls back cleanly and preserves restricted financial history',{skip:!process.env.UNILEVEL_INTEGRATION_DATABASE_URL,timeout:60000},async()=>{
 const f=await createUnilevelDatabase(process.env.UNILEVEL_INTEGRATION_DATABASE_URL!,true,['20261211120000_explicit_registration_pricing','20261211121000_correct_referral_manila_date','20261211130000_scope_registration_pricing_to_city','20261211140000_align_branch_registration_customer_total','20261211150000_equivalent_registration_fulfillment'])
 try{
  const sql=readFileSync('prisma/migrations/20261213030000_registration_scent_selection/migration.sql','utf8')
  const definition=async()=>(await f.owner.query("SELECT pg_get_functiondef('public.validate_registration_pin_fulfillment()'::regprocedure) definition")).rows[0].definition
  const before=await definition()
  await f.owner.query(sql.replace(/^COMMIT;\s*$/m,'ROLLBACK;'))
  assert.equal((await f.owner.query("SELECT to_regclass('public.registration_scent_options') IS NULL absent")).rows[0].absent,true)
  assert.equal(await definition(),before)
  await f.owner.query(sql)
  await f.owner.query('SELECT configure_financial_runtime_role($1)',[new URL(f.runtimeUrl).username])
  const rights=(await f.runtime.query("SELECT has_table_privilege(current_user,'registration_scent_options','SELECT') r,has_table_privilege(current_user,'registration_scent_options','INSERT') i,has_table_privilege(current_user,'registration_scent_options','UPDATE') u,has_table_privilege(current_user,'registration_scent_options','DELETE') d,has_table_privilege(current_user,'registration_scent_options','TRUNCATE') t,has_table_privilege(current_user,'registration_pin_fulfillments','DELETE') history_delete")).rows[0]
  assert.deepEqual(rights,{r:true,i:true,u:true,d:true,t:false,history_delete:false})
  assert.equal((await f.runtime.query('SELECT count(*)::int n FROM registration_scent_options')).rows[0].n,0)
 }finally{await f.close()}
})
