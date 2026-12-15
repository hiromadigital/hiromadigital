import {after, NextRequest, NextResponse} from 'next/server'
import {randomUUID} from 'node:crypto'
import {memberOrigin} from '@/app/lib/v3Stage'
import {verifiedMember} from '@/app/lib/verifiedMember'
import {allowUsernameReminder} from '@/app/lib/loginRateLimit'
import {sendUsername} from '@/app/lib/v3Email'

export async function POST(req:NextRequest) {
  const origin=memberOrigin()
  if(!origin || req.headers.get('origin')!==origin || req.headers.get('host')!==new URL(origin).host ||
    !req.headers.get('content-type')?.startsWith('application/json') || Number(req.headers.get('content-length'))>1024)
    return NextResponse.json({error:'Use the member portal to request your username.'},{status:403})
  const body=await req.json().catch(()=>null)
  const email=typeof body?.email==='string'?body.email.trim().toLowerCase():''
  if(email.length>254 || !/^[^@\s<>,;]+@[^@\s<>,;]+\.[^@\s<>,;]+$/.test(email))
    return NextResponse.json({error:'Enter a valid email address.'},{status:400})
  if(await allowUsernameReminder(req.headers,email)){
    after(async()=>{
      try {
        const member=await verifiedMember(email)
        if(member) await sendUsername(email,member.username,'reminder',randomUUID())
      } catch { console.error('Username reminder unavailable') }
    })
  }
  return NextResponse.json({ok:true})
}
