import test from 'node:test'
import assert from 'node:assert/strict'
import { Client } from 'pg'
import { canReadSponsorView,sponsorPage,sponsorScopeQuery,sponsorRootQuery,sponsorChildrenQuery,SPONSOR_PAGE_SIZE } from '../src/app/lib/sponsorGenealogy'

test('sponsor view honors reseller, owner and delegated employee permissions',()=>{
  assert.equal(canReadSponsorView(null,false),false)
  assert.equal(canReadSponsorView({role:'reseller'},false),true)
  assert.equal(canReadSponsorView({role:'reseller'},true),false)
  assert.equal(canReadSponsorView({role:'admin'},false),false)
  assert.equal(canReadSponsorView({role:'admin'},true),true)
  for(const kind of ['is_staff','is_admin_delegate']) {
    assert.equal(canReadSponsorView({role:'admin',[kind]:true},true),false)
    assert.equal(canReadSponsorView({role:'admin',[kind]:true,permissions:['resellers:view']},true),true)
  }
  for(const role of ['city','provincial','regional','staff']) assert.equal(canReadSponsorView({role},true),false)
})
test('pagination rejects unbounded or invalid offsets',()=>{
  for(const value of [null,'NaN','Infinity','-1','0','1.2','10001']) assert.equal(sponsorPage(value),1)
  assert.equal(sponsorPage('2'),2)
})
const connection = process.env.SPONSOR_TEST_DATABASE_URL
test('real SQL follows sponsorship, isolates teams, bounds cycles and pages without exposing contact data',{skip:!connection},async()=>{
  const target = new URL(connection!)
  assert.ok(['localhost','127.0.0.1'].includes(target.hostname),'Requires an explicit isolated local database')
  const db = new Client({connectionString:connection})
  await db.connect()
  try {
    await db.query('BEGIN')
    // Temporary tables shadow application tables; no persistent rows are touched.
    await db.query(`CREATE TEMP TABLE users(id text,member_id text,username text,full_name text,status text,created_at timestamptz,role text);
      CREATE TEMP TABLE binary_tree_nodes(id text,user_id text,parent_id text,sponsor_id text);
      CREATE TEMP TABLE reseller_profiles(user_id text,package_id text,rank text);
      CREATE TEMP TABLE packages(id text,name text);`)
    const add = async(id:string,sponsor:string|null,parent:string|null)=>{
      await db.query("INSERT INTO users VALUES($1,$1,$1,$1,'active',now(),'reseller')",[id])
      await db.query('INSERT INTO binary_tree_nodes VALUES($1,$1,$2,$3)',[id,parent,sponsor])
    }
    await add('a',null,null);await add('outside',null,null)
    await add('b','a','outside') // Sponsored by a but placed under someone else.
    await add('spillover','outside','a') // Placement is not sponsor authorization.
    await add('grandchild','b','spillover')
    for(let i=0;i<12;i++) await add(`ref-${i}`,'a','outside')
    const run = (q:ReturnType<typeof sponsorScopeQuery>)=>db.query(q.text,[...q.values])
    for(const id of ['a','b','grandchild']) assert.equal((await run(sponsorScopeQuery('a',id))).rows[0].allowed,true)
    for(const id of ['outside','spillover','missing']) assert.equal((await run(sponsorScopeQuery('a',id))).rows[0].allowed,false)
    const first=(await run(sponsorChildrenQuery('a',1,''))).rows
    assert.equal(first.length,SPONSOR_PAGE_SIZE+1) // Extra row is hasMore, trimmed by API.
    assert.ok(first.some(row=>row.user_id==='b'))
    assert.ok(!first.some(row=>row.user_id==='spillover'))
    const second=(await run(sponsorChildrenQuery('a',2,''))).rows
    assert.equal(second.length,1)
    assert.ok(!first.slice(0,SPONSOR_PAGE_SIZE).some(row=>row.user_id===second[0].user_id))
    assert.equal((await run(sponsorChildrenQuery('a',1,'b'))).rows.length,1)
    assert.equal((await run(sponsorChildrenQuery('a',1,"' OR 1=1 --"))).rows.length,0)
    const member=(await run(sponsorRootQuery('b'))).rows[0]
    assert.equal(member.sponsor_username,'a')
    assert.equal(member.placement_parent_username,'outside')
    assert.equal(member.direct_referrals,1)
    assert.equal('mobile' in member,false);assert.equal('password_hash' in member,false)
    await add('cycle1','cycle2',null);await add('cycle2','cycle1',null)
    assert.equal((await run(sponsorScopeQuery('a','cycle1'))).rows[0].allowed,false)
    for(let i=0;i<=101;i++) await add(`deep-${i}`,i?`deep-${i-1}`:null,null)
    assert.equal((await run(sponsorScopeQuery('deep-0','deep-100'))).rows[0].allowed,true)
    assert.equal((await run(sponsorScopeQuery('deep-0','deep-101'))).rows[0].allowed,false)
  } finally {await db.query('ROLLBACK');await db.end()}
})
