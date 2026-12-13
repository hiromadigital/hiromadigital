import {getCurrentUser} from '@/app/lib/auth'
import prisma from '@/app/lib/prisma'
import {starterPricing,StarterUnavailable} from '@/app/lib/starterPricing'

export async function GET() {
  const user=await getCurrentUser()
  if(user?.role!=='reseller') return Response.json({error:'Unauthorized'},{status:403})
  const prices=await starterPricing(prisma).catch(error=>{
    if(error instanceof StarterUnavailable) return null
    throw error
  })
  if(!prices) return Response.json({error:'Starter pricing is unavailable.'},{status:409})
  const {price,reseller_price}=prices
  return Response.json({price,reseller_price},{headers:{'Cache-Control':'private, no-store'}})
}
