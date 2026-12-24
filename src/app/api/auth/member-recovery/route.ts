import {after,NextRequest} from 'next/server'
import {randomUUID} from 'node:crypto'
import {memberOrigin} from '@/app/lib/v3Stage'
import {getClientInfo} from '@/app/lib/auditLog'
import {allowRecoveryRequest} from '@/app/lib/loginRateLimit'
import {recoveryLookup,sendRecovery,resetMemberPassword} from '@/app/lib/memberRecovery'

export async function POST(req:NextRequest){
 const origin=memberOrigin()
 const reply=(data:object,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}})
 if(!origin || req.headers.get('origin')!==origin || req.headers.get('host')!==new URL(origin).host ||
    !req.headers.get('content-type')?.startsWith('application/json') || Number(req.headers.get('content-length'))>2048)
   return reply({error:'Use the member portal.'},403)
 const body=await req.json().catch(()=>null)
 if(!body||typeof body!=='object')return reply({error:'Invalid request.'},400)
 try{
   if(body.step==='reset'){
     const {ticket,code,password}=body
     const invalid=()=>reply({error:'Invalid or expired code. Check your latest email or request a new code.'},400)
     if(typeof ticket!=='string'||!/^reset-[a-f0-9-]{36}$/.test(ticket)||typeof code!=='string'||!/^\d{8}$/.test(code))return invalid()
     if(typeof password!=='string'||password.trim().length<10||Buffer.byteLength(password)>72)
       return reply({error:'Use at least 10 characters and at most 72 bytes.'},400)
     if(!await allowRecoveryRequest(req.headers,ticket))return invalid()
     const ok=await resetMemberPassword(ticket,code,password,getClientInfo(req))
     return ok?reply({ok:true}):invalid()
   }
   const input=recoveryLookup(body)
   if(!input)return reply({error:'Check the required details and try again.'},400)
   const ticket='reset-'+randomUUID()
   const allowed=await allowRecoveryRequest(req.headers,'identifier' in input?input.identifier:input.mobile)
   if(!allowed)return reply({error:'Too many attempts. Wait 15 minutes before requesting another email.'},429)
   after(async()=>{
     try{await sendRecovery(input,ticket)}catch{console.error('Member recovery unavailable')}
   })
   return reply({ok:true,ticket})
 }catch{return reply({error:'Recovery unavailable. Please try again later.'},503)}
}
