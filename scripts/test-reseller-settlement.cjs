// In-memory PostgreSQL only. No environment credentials or network connections.
const {PGlite}=require('@electric-sql/pglite')
const assert=require('node:assert/strict')
const fs=require('node:fs')
;(async()=>{
 const db=new PGlite()
 const exec=sql=>db.exec(sql)
 const value=async sql=>Object.values((await db.query(sql)).rows[0])[0]
 await exec(`
 create role hiroma_app_runtime;create role anon;create role authenticated;create role service_role;
 create table walk_in_member_scan_proofs(token_hash text,distributor_id text,reseller_id text,used_at timestamptz,expires_at timestamptz);
 grant insert on walk_in_member_scan_proofs to hiroma_app_runtime;
 create table users(id text primary key,username text,role text,status text default 'active',login_disabled boolean default false);
 create table products(id text primary key,name text,type text,is_active boolean,price int,cost_price int,reseller_price int,city_price int);
 create table inventory(owner_id text,product_id text,quantity int,reserved_quantity int,updated_at timestamptz);
 create table distributor_profiles(user_id text,dist_level text,is_active boolean);
 create table v3_memberships(user_id text primary key,verified_bottles int,approved_tier text,approved_at timestamptz);
 create table v3_referrals(user_id text primary key,sponsor_id text,verified_at timestamptz);
 insert into users(id,role) values ('city','city'),('branch','city'),('boss','admin'),('s','reseller'),('b','reseller'),('c','reseller'),('m','reseller');
 insert into distributor_profiles values('city','city',true),('branch','branch',true);
 insert into products values('p','A','physical',true,249,110,199,179);
 insert into inventory values('city','p',30,1,null),('branch','p',30,1,null);
 insert into v3_memberships values('b',5,'reseller',now()),('c',5,'reseller',now()),('m',0,null,null);
 insert into v3_referrals select user_id,'s',now() from v3_memberships;
 grant select on users,v3_memberships to hiroma_app_runtime;`)
 await exec("alter table v3_memberships add column approved_by text,add constraint v3_memberships_check check(true);update v3_memberships set approved_by='boss' where approved_tier is not null")
 for(const name of ['rewards-readonly','retail-settlement','reseller-settlement','outlet-confirmation','reseller-minimum','reseller-volume'])await exec(fs.readFileSync('prisma/v3-release-candidate/'+name+'.sql','utf8'))
 await exec("insert into v3_bottle_catalog values('p',219,true);insert into v3_pilot_outlets values('city',true),('branch',true);set role hiroma_app_runtime")
 const sale=(ref,outlet,buyer,n=5,price=199)=>exec(`insert into walk_in_member_scan_proofs values('${ref}','${outlet}','${buyer}',now(),now()+interval '5 minutes');insert into v3_sale_submissions(proof_hash,payment_ref,method,outlet_id,buyer_id,product_id,units,price,channel) values('${ref}','${ref}','cash','${outlet}','${buyer}','p',${n},${price},'${outlet}')`)
 const outletSale=(ref,outlet,buyer,n,price,paid,method='cash')=>exec(`insert into walk_in_member_scan_proofs values('${ref}','${outlet}','${buyer}',now(),now()+interval '5 minutes');insert into v3_sale_submissions(proof_hash,payment_ref,method,outlet_id,buyer_id,product_id,units,price,channel,tendered) values('${ref}','${ref}','${method}','${outlet}','${buyer}','p',${n},${price},'${outlet}',${paid})`)
 const confirm=(ref,owner)=>exec(`update v3_sale_submissions set approved=true,reviewer='${owner}',retail_checked=(price=199) where payment_ref='${ref}'`)
 const review=(ref,checked=true,approve=true)=>exec(`update v3_sale_submissions set approved=${approve},reviewer='boss',retail_checked=${checked} where payment_ref='${ref}'`)
 await assert.rejects(sale('NOFUND','city','b'),/reserve/)
 await assert.rejects(sale('TOOFEW','branch','b',2))
 await assert.rejects(sale('RETAIL','branch','m'))
 await assert.rejects(sale('WRONGP','branch','b',5,219))
 await exec("reset role;insert into v3_funding_ledger(account,owner_id,reference,actor_id,delta) values('company_reserve','city','credit:TEST','boss',100);set role hiroma_app_runtime")
 await sale('CITY01','city','b')
 await assert.rejects(sale('DOUBLE','city','c'),/reserve/)
 await assert.rejects(review('CITY01',false),/verification/)
 await assert.rejects(confirm('CITY01','city'))
 await review('CITY01')
 await review('CITY01') // RLS ignores a second approval
 await sale('CANCEL','branch','b')
 await review('CANCEL',false,false)
 await sale('REVOKE','branch','b')
 await exec("reset role;update v3_memberships set approved_tier=null,approved_by=null,approved_at=null where user_id='b';set role hiroma_app_runtime")
 await assert.rejects(review('REVOKE'))
 await review('REVOKE',false,false)
 await exec("reset role;update v3_memberships set approved_tier='reseller',approved_by='boss',approved_at=now() where user_id='b';set role hiroma_app_runtime")
 await outletSale('BRANCH','branch','b',5,199,1000)
 await assert.rejects(confirm('BRANCH','city'))
 await confirm('BRANCH','branch')
 await confirm('BRANCH','branch')
 await assert.rejects(sale('BRANCH','branch','b'))
 await assert.rejects(outletSale('LOWPAY','branch','m',1,249,248))
 await assert.rejects(outletSale('BADPAY','branch','m',1,249,250,'gcash'))
 await outletSale('FIRST5','branch','m',5,249,1245,'gcash')
 await confirm('FIRST5','branch')
 await sale('SIXTH1','branch','m',1,219)
 await review('SIXTH1',false)
 await exec('reset role')
 assert.equal(await value("select count(*)::int from v3_bottle_orders where tier='reseller' and total=995 and sponsor_override=50 and nationwide_pool=50 and load_debit=0"),2)
 assert.equal(await value("select sum(amount)::int from v3_reward_credits where bucket='override' and beneficiary='s'"),110)
 assert.equal(await value("select sum(amount)::int from v3_reward_credits where bucket='affiliate'"),250)
 assert.equal(await value("select sum(amount)::int from v3_reward_credits where bucket='pool'"),110)
 assert.equal(await value("select sum(delta)::int from v3_funding_ledger"),0)
 assert.equal(await value("select quantity from inventory where owner_id='city'"),25)
 assert.equal(await value("select quantity from inventory where owner_id='branch'"),19)
 assert.equal(await value("select sum(reserved_quantity)::int from inventory"),2)
 await exec("insert into v3_funding_ledger(account,owner_id,reference,actor_id,delta) values('city_load','city','credit:CITYTEST','boss',20);set role hiroma_app_runtime")
 await outletSale('INCITY','city','m',1,219,500)
 await confirm('INCITY','city')
 await exec('reset role')
 assert.equal(await value("select verified_bottles from v3_memberships where user_id='m'"),7)
 assert.equal(await value("select sum(delta)::int from v3_funding_ledger"),0)
 await exec("update v3_reseller_settings set minimum=4;set role hiroma_app_runtime")
 await assert.rejects(outletSale('MINERR','branch','b',3,199,597))
 await exec("reset role;update v3_reseller_settings set minimum=3;set role hiroma_app_runtime")
 await outletSale('THREEB','branch','b',3,199,597)
 await confirm('THREEB','branch')
 await exec("reset role;insert into v3_funding_ledger(account,owner_id,reference,actor_id,delta) values('company_reserve','city','credit:MINCITY','boss',60);set role hiroma_app_runtime")
 await assert.rejects(outletSale('TWOCIT','city','c',2,199,398))
 await outletSale('THREEC','city','c',3,199,597)
 await confirm('THREEC','city')
 await exec('reset role')
 assert.equal(await value("select sum(units)::int from v3_bottle_orders where payment_ref like 'THREE%'"),6)
 await exec("update v3_memberships set approved_tier='reseller',approved_at=now(),returning_authorization='Returning reseller',verified_bottles=1 where user_id='m';insert into v3_funding_ledger(account,owner_id,reference,actor_id,delta) values('city_load','city','credit:SMALLSALE','boss',40);set role hiroma_app_runtime")
 await assert.rejects(outletSale('WRONG1','branch','m',1,249,249))
 await outletSale('SINGLE','branch','m',1,219,219)
 await confirm('SINGLE','branch')
 await outletSale('DOUBLE2','city','m',2,219,438)
 await confirm('DOUBLE2','city')
 await assert.rejects(outletSale('WRONG3','branch','m',3,219,657))
 await outletSale('WHOLE3','branch','m',3,199,597)
 await confirm('WHOLE3','branch')
 await exec('reset role')
 assert.equal(await value("select verified_bottles from v3_memberships where user_id='m'"),7)
 assert.equal(await value("select sum(sponsor_override)::int from v3_bottle_orders where payment_ref in ('SINGLE','DOUBLE2','WHOLE3')"),60)
 console.log('PASS City and Branch reseller, retail and loyalty settlement')
 await db.close()
})().catch(e=>{console.error(e.stack,e.detail,e.where,e.position);process.exit(1)})
