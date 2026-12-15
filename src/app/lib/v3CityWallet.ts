import {randomUUID} from 'node:crypto'
import {getCurrentUser} from './auth'
import prisma from './prisma'
import {previewOrigin} from './v3Stage'

export async function walletOwner(admin:boolean){
  if(!previewOrigin())return false
  const u=await getCurrentUser()
  return !!u&&!u.is_staff&&!u.is_admin_delegate&&(admin
    ? u.role==='admin'&&u.id==='preview_main'
    : u.role==='city'&&u.id==='preview_tacloban')
}

export async function postLoad(req:Request,admin:boolean){
  if(process.env.NODE_ENV==='development'&&!previewOrigin()){
    const {demoPost}=await import('./localLoadRehearsal')
    return demoPost(req,admin)
  }
  const origin=previewOrigin()
  if(!origin||req.headers.get('origin')!==origin||req.headers.get('host')!==new URL(origin).host||!await walletOwner(admin))
    return new Response(null,{status:403})
  const body=await req.json().catch(()=>null)
  const fail=(error:string)=>Response.json({error},{status:409})
  try{
    if(admin){
      if(typeof body?.id!=='string'||typeof body.approved!=='boolean'||(body.approved&&body.verified!==true))
        return fail('Confirm the test payment first.')
      const n=await prisma.$executeRaw`INSERT INTO v3_city_reviews(id,reviewer,approved)
        SELECT id,'preview_main',${body.approved} FROM v3_city_load_requests
        WHERE id::text=${body.id} ON CONFLICT DO NOTHING`
      if(!n)return fail('Already reviewed or unavailable. Refresh the list.')
    }else{
      const ref=typeof body?.reference==='string'?body.reference.trim().toUpperCase():''
      if(!/^[A-Z0-9-]{6,48}$/.test(ref)||!Number.isInteger(body.pesos)||body.pesos<1||body.pesos>100000)
        return fail('Use whole pesos from 1 to 100,000 and a 6–48 character payment reference.')
      const n=await prisma.$executeRaw`INSERT INTO v3_city_load_requests(id,owner_id,pesos,reference)
        VALUES(${randomUUID()}::uuid,'preview_tacloban',${body.pesos},${ref}) ON CONFLICT DO NOTHING`
      if(!n)return fail('This payment reference already exists. Check request history.')
    }
    return Response.json({ok:true})
  }catch{return fail('Could not confirm the change. Check history before retrying.')}
}
