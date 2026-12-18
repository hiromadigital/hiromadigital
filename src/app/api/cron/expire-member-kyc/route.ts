import prisma from '@/app/lib/prisma'

export async function GET(req:Request){
 if(!process.env.CRON_SECRET||req.headers.get('authorization')!=='Bearer '+process.env.CRON_SECRET)
   return new Response(null,{status:403})
 const expired=await prisma.$executeRaw`UPDATE v3_member_verification SET state='retry',proof=NULL,doc_hash=NULL
   WHERE state='submitted' AND submitted_at<=now()-interval '7 days'`
 return Response.json({expired})
}
