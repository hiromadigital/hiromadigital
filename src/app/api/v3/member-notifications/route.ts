import {getCurrentUser} from '@/app/lib/auth'
import prisma from '@/app/lib/prisma'
import {memberOrigin} from '@/app/lib/v3Stage'
import {notificationPage,readNotifications} from '@/app/lib/memberNotifications'

async function member(req:Request){
  const origin=memberOrigin()
  if(!origin||req.headers.get('host')!==new URL(origin).host||
    (req.method!=='GET'&&req.headers.get('origin')!==origin))return
  const u=await getCurrentUser()
  if(u?.id.startsWith('v3_')&&u.role==='reseller'&&!u.is_staff&&!u.actor_id&&!u.is_admin_delegate)return u.id
}

export async function GET(req:Request){
  const id=await member(req)
  if(!id)return new Response(null,{status:403})
  const params=new URL(req.url).searchParams
  const page=Number(params.get('page')??1)
  if(!Number.isSafeInteger(page)||page<1||page>100000)return new Response(null,{status:400})
  const [row]=await prisma.$queryRaw<{report:object}[]>(notificationPage(id,page,params.get('unread')==='true'))
  return Response.json(row.report,{headers:{'Cache-Control':'private, no-store'}})
}

export async function PATCH(req:Request){
  const id=await member(req)
  if(!id)return new Response(null,{status:403})
  const body=await req.json().catch(()=>null)
  if(body?.all!==true&&(typeof body?.id!=='string'||!/^[a-f0-9]{32}$/.test(body.id)))return new Response(null,{status:400})
  await prisma.$executeRaw(readNotifications(id,body.all===true?null:body.id))
  return new Response(null,{status:204})
}
