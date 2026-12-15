import type {NextRequest} from 'next/server'
import {withAdminActivity} from '@/app/lib/adminActivity'
import {settlementOrigin} from '@/app/lib/v3Stage'
import {postLoad} from '@/app/lib/v3CityWallet'

export async function POST(req:NextRequest){
  if(!settlementOrigin()&&process.env.NODE_ENV!=='development')return new Response(null,{status:403})
  return withAdminActivity(req,()=>postLoad(req,true))
}
