import test from 'node:test'
import assert from 'node:assert/strict'
import {allowedNext,headquarters,stockOwner,ensureHQProduct} from '../src/app/lib/headquarters'
import {resolveOrderingSupplier} from '../src/app/lib/orderingSupplier'
import {PGlite} from '@electric-sql/pglite'
import {readFileSync} from 'node:fs'

test('HQ release can only follow preparation and pickup readiness',()=>{
 assert.ok(allowedNext('pending','prepare'))
 assert.ok(allowedNext('processing','ready'))
 assert.ok(allowedNext('ready_for_pickup','release'))
 for(const state of ['pending','processing','delivered','cancelled'])assert.equal(allowedNext(state,'release'),false)
 assert.equal(allowedNext('delivered','cancel'),false)
})
test('only the designated branch supplies direct City orders, later branches stay separate',async()=>{
 const db=new PGlite()
 try{
 await db.exec(`
 CREATE ROLE hiroma_app_runtime;CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role;
 CREATE TABLE users(id text PRIMARY KEY,username text,full_name text,role text,status text DEFAULT 'active',login_disabled boolean DEFAULT false);
 CREATE TABLE distributor_profiles(user_id text,dist_level text,is_active boolean DEFAULT true);
 CREATE TABLE orders(id text PRIMARY KEY,order_number text,seller_id text,paid_at timestamp,created_at timestamp,payment_method text,total_amount numeric,is_non_member_sale boolean,payment_status text,status text);
 CREATE TABLE v3_sales_history(ticket uuid,payment_ref text,method text,price int,units int,outlet_id text,approved boolean);
 CREATE TABLE v3_retail_receipts(payment_ref text,outlet_id text,settled_at timestamptz);
 CREATE TABLE pos_transactions(id uuid,receipt_number text,finalized_at timestamptz,server_received_at timestamptz,payment_method_snapshot text,total_snapshot numeric,owner_id text,order_id text,status text,transaction_type text);
 CREATE TABLE pos_registration_intakes(id uuid,receipt_number text,local_created_at timestamptz,payment_method_snapshot text,amount_snapshot numeric,owner_id text,status text);
 INSERT INTO users(id,username,full_name,role) VALUES('A','hiroadmin','Admin','admin'),('S','branch.sogod','Sogod','city');
 INSERT INTO distributor_profiles(user_id,dist_level) VALUES('S','branch');
 `)
 await db.exec(readFileSync('prisma/v3-release-candidate/sogod-hq.sql','utf8'))
 await db.exec(`
 INSERT INTO users(id,username,full_name,role) VALUES('B','branch.other','Sogod','city');
 INSERT INTO distributor_profiles(user_id,dist_level) VALUES('B','branch');
 INSERT INTO orders(id,seller_id,total_amount,payment_status,status) VALUES('o','S',537,'paid','delivered'),('other','B',1000,'paid','delivered'),('pending','S',200,'unpaid','pending');
 INSERT INTO hq_dispatch(order_id,kind) VALUES('o','City');
 INSERT INTO pos_transactions(order_id,owner_id,total_snapshot,status,transaction_type) VALUES('o','S',537,'approved','member_sale');
 INSERT INTO v3_sales_history VALUES(gen_random_uuid(),'cash1','cash',249,1,'S',true);
 INSERT INTO v3_retail_receipts VALUES('cash1','S',now());
 `)
 assert.equal((await db.query<{total:number}>('select sum(amount)::int as total from hq_collections')).rows[0].total,786)
 await assert.rejects(db.exec("insert into hq_site(outlet,company) values('B','A')"))
 let level='city'
 await db.exec('CREATE TABLE inventory(id text, owner_id text, product_id text, quantity int, reserved_quantity int, low_stock_threshold int, updated_at timestamp, UNIQUE(owner_id,product_id))')
 const writer={$executeRaw:async(sql:TemplateStringsArray,...args:unknown[])=>{await db.query(sql.reduce((s,p,i)=>s+(i?'$'+i:'')+p,''),args);return 1}} as unknown as Parameters<typeof ensureHQProduct>[0]
 const product={id:'P',type:'physical',is_active:true}
 await ensureHQProduct(writer,product)
 assert.deepEqual((await db.query('select owner_id,quantity from inventory')).rows,[{owner_id:'S',quantity:0}])
 await db.exec('update inventory set quantity=7')
 await ensureHQProduct(writer,product)
 await ensureHQProduct(writer,{...product,id:'D',type:'digital'})
 await ensureHQProduct(writer,{...product,id:'I',is_active:false})
 assert.deepEqual((await db.query('select owner_id,quantity from inventory')).rows,[{owner_id:'S',quantity:7}])
 const adapter={
   $queryRaw:async(sql:TemplateStringsArray,...args:unknown[])=>(await db.query(sql.reduce((s,p,i)=>s+(i?'$'+i:'')+p,''),args)).rows,
   distributorProfile:{findUnique:async()=>({dist_level:level,is_active:true})},
   user:{findFirst:async()=>({id:'A'})}
 } as unknown as Parameters<typeof resolveOrderingSupplier>[0]&Parameters<typeof headquarters>[0]
 assert.equal(await stockOwner(adapter,'A'),'S')
 assert.equal(await stockOwner(adapter,'B'),'B')
 assert.equal(await stockOwner(adapter,'S'),'S')
 assert.equal((await resolveOrderingSupplier(adapter,'buyer','city'))?.id,'S')
 level='branch'
 assert.equal((await resolveOrderingSupplier(adapter,'B','city'))?.id,'A')
 await db.exec("update distributor_profiles set is_active=false where user_id='S'")
 level='city'
 assert.equal(await resolveOrderingSupplier(adapter,'buyer','city'),null)
 }finally{await db.close()}
})
