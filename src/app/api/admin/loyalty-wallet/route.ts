import type {NextRequest} from 'next/server'
import {withAdminActivity} from '@/app/lib/adminActivity'
import {postLoad} from '@/app/lib/v3CityWallet'

export async function POST(req:NextRequest){
  if(process.env.NODE_ENV!=='development')return new Response(null,{status:403})
  return withAdminActivity(req,()=>postLoad(req,true))
}
