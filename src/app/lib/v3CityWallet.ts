import {randomUUID} from 'node:crypto'
import {getCurrentUser} from './auth'
import prisma from './prisma'
import {previewOrigin,settlementOrigin} from './v3Stage'

export async function walletOwner(admin:boolean){
  if(settlementOrigin()||!previewOrigin())return false
  const u=await getCurrentUser()
  return !!u&&!u.is_staff&&!u.is_admin_delegate&&(admin
    ? u.role==='admin'&&u.id==='preview_main'
    : u.role==='city'&&u.id==='preview_tacloban')
}

export async function postLoad(req:Request,admin:boolean){
  const pilot=settlementOrigin(process.env,admin)
  if(pilot){
    if(req.headers.get('origin')!==pilot||req.headers.get('host')!==new URL(pilot).host)return new Response(null,{status:403})
    const user=await getCurrentUser()
    if(!user||user.role!==(admin?'admin':'city')||user.actor_id||user.is_staff||user.is_admin_delegate)return new Response(null,{status:403})
    const b=await req.json().catch(()=>null)
    const fail=(error:string)=>Response.json({error},{status:409})
    try{
      if(b?.step==='list'){
        const rows=admin?await prisma.$queryRaw`SELECT l.ticket,l.pesos,l.payment_ref,u.username outlet,l.approved FROM v3_load_submissions l
          JOIN users u ON u.id=l.outlet_id WHERE l.approved IS NULL ORDER BY l.submitted_at LIMIT 50`
          :await prisma.$queryRaw`SELECT ticket,pesos,payment_ref,approved FROM v3_load_submissions WHERE outlet_id=${user.id} ORDER BY submitted_at DESC LIMIT 50`
        return Response.json(rows,{headers:{'Cache-Control':'private, no-store'}})
      }
      const ref=typeof b?.reference==='string'?b.reference.trim().toUpperCase():''
      if(!admin||b?.approved===true){
        if(!/^[A-Z0-9_-]{6,48}$/.test(ref)||!Number.isSafeInteger(b?.pesos)||b.pesos<1||b.pesos>100000)
          return fail('Check the reference and whole peso amount.')
      }
      if(admin){
        if(typeof b?.ticket!=='string'||typeof b.approved!=='boolean'||(b.approved&&b.verified!==true))return fail('Verify the deposit first.')
        const n=await prisma.$executeRaw`UPDATE v3_load_submissions SET approved=${b.approved},reviewer=${user.id}
          WHERE ticket=${b.ticket}::uuid AND approved IS NULL AND
          (NOT ${b.approved} OR (payment_ref=${ref} AND pesos=${b.approved?b.pesos:0}))`
        if(n!==1)return fail('Deposit mismatch or already reviewed.')
      }else{
        await prisma.$executeRaw`INSERT INTO v3_load_submissions(outlet_id,payment_ref,pesos) VALUES(${user.id},${ref},${b.pesos})`
      }
      return Response.json({ok:true})
    }catch{return fail('Check the outlet and payment reference. Refresh before retrying.')}
  }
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
