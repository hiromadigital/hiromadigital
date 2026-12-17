import test from 'node:test'
import assert from 'node:assert/strict'
import {PGlite} from '@electric-sql/pglite'
import {purchaseHistory,type PurchaseReport} from '../src/app/lib/outletPurchaseHistory'

test('lifetime totals span pages, exclude other buyers and unverified sales, and count only loyalty savings',async()=>{
 const db=new PGlite()
 try{
  await db.exec(`
    create table users(id text,username text);
    create table products(id text,name text);
    create table v3_sale_submissions(ticket text,method text,payment_ref text,units int,price int,submitted_at timestamptz,approved boolean,channel text,outlet_id text,product_id text,buyer_id text);
    insert into users values('branch','branch.sogod');
    insert into products values('p','VICTORIA');
    insert into v3_sale_submissions select n::text,'cash','CASH-'||n,1,249,now(),true,'branch','branch','p','mary' from generate_series(1,11) n;
    insert into v3_sale_submissions values
      ('loyal','gcash','SECRET',2,219,now(),true,'branch','branch','p','mary'),
      ('resell','cash','R',5,199,now(),true,'branch','branch','p','mary'),
      ('pending','cash','P',4,219,now(),null,'branch','branch','p','mary'),
      ('reject','cash','X',2,249,now(),false,'branch','branch','p','mary'),
      ('other','cash','PRIVATE',4,249,now(),true,'branch','branch','p','other');
  `)
  async function report(page:number){
   const q=purchaseHistory('mary',page)
   return (await db.query<{report:PurchaseReport}>(q.text,q.values)).rows[0].report
  }
  const a=await report(1),b=await report(2)
  assert.deepEqual([a.total,a.bottles,a.spent,a.saved],[15,18,11*249+438+995,60])
  assert.deepEqual([a.rows.length,b.rows.length,b.spent],[10,5,a.spent])
  const rows=[...a.rows,...b.rows]
  assert.equal(new Set(rows.map(r=>r.receipt)).size,15)
  assert.equal(rows.find(r=>r.method==='gcash')?.receipt,'loyal')
  assert.doesNotMatch(JSON.stringify(rows),/SECRET|PRIVATE/)
 }finally{await db.close()}
})
