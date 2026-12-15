import 'server-only'
import {randomUUID} from 'node:crypto'
import {join} from 'node:path'
import {mkdirSync} from 'node:fs'
import {getCurrentUser} from './auth'
import prisma from './prisma'
import {previewOrigin} from './v3Stage'

export async function rehearsalOwner(admin:boolean){
  if(process.env.NODE_ENV!=='development'||previewOrigin())return null
  const u=await getCurrentUser()
  if(!u||u.is_staff||u.is_admin_delegate||(u.actor_id&&u.actor_id!==u.id)||u.role!==(admin?'admin':'city'))return null
  return prisma.user.findFirst({where:{id:u.id,status:'active',role:u.role,login_disabled:false,
    ...(admin?{admin_access_managed:false}:{distributor_profile:{is:{dist_level:'city',is_active:true}}})},
    select:{id:true,username:true}})
}

// Localhost rehearsal only. No payment or POS write access to the connected database.
async function openDemo(){
  if(process.env.NODE_ENV!=='development'||previewOrigin())throw Error('Local only')
  type DemoDb={
    exec(sql:string):void
    prepare(sql:string):{
      all(...args:(number|string)[]):Record<string,unknown>[]
      run(...args:(number|string)[]):{changes:number}
    }
    close():void
  }
  const {DatabaseSync}=(process as unknown as {getBuiltinModule(name:string):{
    DatabaseSync:new(path:string)=>DemoDb
  }}).getBuiltinModule('node:sqlite')
  const dir=join(process.cwd(),'.next','cache','wallet-rehearsal')
  mkdirSync(dir,{recursive:true})
  const db=new DatabaseSync(join(dir,'demo.sqlite'))
  db.exec(`PRAGMA busy_timeout=3000;
    CREATE TABLE IF NOT EXISTS requests(
      id TEXT PRIMARY KEY,owner TEXT NOT NULL,outlet TEXT NOT NULL,
      reference TEXT UNIQUE NOT NULL,pesos INTEGER NOT NULL CHECK(pesos BETWEEN 1 AND 100000),
      submitted TEXT DEFAULT CURRENT_TIMESTAMP,approved INTEGER CHECK(approved IN (0,1)),
      reviewer TEXT,reviewed TEXT);
    CREATE TRIGGER IF NOT EXISTS final_review BEFORE UPDATE ON requests WHEN OLD.approved IS NOT NULL
      BEGIN SELECT RAISE(ABORT,'Already reviewed'); END;`)
  return db
}
export async function demoReport(admin:boolean,owner:string){
  const db=await openDemo()
  try{
    return db.prepare(`SELECT id,outlet,reference,pesos,approved,reviewer,
      datetime(submitted,'+8 hours') stamp,datetime(reviewed,'+8 hours') reviewed
      FROM requests WHERE ?=1 OR owner=? ORDER BY approved IS NULL DESC,rowid DESC`).all(Number(admin),owner)
  }finally{db.close()}
}
export async function demoPost(req:Request,admin:boolean){
  const origin=req.headers.get('origin')
  if(!origin||!/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin)||new URL(origin).host!==req.headers.get('host'))
    return new Response(null,{status:403})
  const owner=await rehearsalOwner(admin)
  if(!owner)return new Response(null,{status:403})
  const body=await req.json().catch(()=>null)
  const fail=(error:string)=>Response.json({error},{status:409})
  const db=await openDemo()
  try{
    if(admin){
      if(typeof body?.id!=='string'||typeof body.approved!=='boolean'||(body.approved&&body.verified!==true))return fail('Verify the test payment first.')
      const result=db.prepare('UPDATE requests SET approved=?,reviewer=?,reviewed=CURRENT_TIMESTAMP WHERE id=? AND approved IS NULL')
        .run(Number(body.approved),owner.username,body.id)
      if(!result.changes)return fail('Request unavailable or already reviewed. Refresh the list.')
    }else{
      const ref=typeof body?.reference==='string'?body.reference.trim().toUpperCase():''
      if(!/^[A-Z0-9-]{6,48}$/.test(ref)||!Number.isInteger(body.pesos)||body.pesos<1||body.pesos>100000)return fail('Check the amount and test reference.')
      const result=db.prepare('INSERT INTO requests(id,owner,outlet,reference,pesos) VALUES(?,?,?,?,?) ON CONFLICT DO NOTHING')
        .run(randomUUID(),owner.id,owner.username,ref,body.pesos)
      if(!result.changes)return fail('Reference already submitted. Check request history.')
    }
    return Response.json({ok:true})
  }finally{db.close()}
}

// Keep practice decisions and their audit events on the same machine.
export async function recordPracticeAudit(event:{user_id?:string|null;activity_type:string;metadata?:unknown}){
  const db=await openDemo()
  try{
    db.exec('CREATE TABLE IF NOT EXISTS audit(actor TEXT NOT NULL,event TEXT NOT NULL,request_id TEXT NOT NULL,at TEXT DEFAULT CURRENT_TIMESTAMP)')
    db.prepare('INSERT INTO audit(actor,event,request_id) VALUES(?,?,?)')
      .run(String(event.user_id),event.activity_type,String((event.metadata as {audit_request_id:string}).audit_request_id))
  }finally{db.close()}
}
