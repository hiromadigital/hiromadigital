import {pendingActivation} from '@/app/lib/pendingActivation'
import { NextRequest, NextResponse } from 'next/server'
import { getCurrentUser } from '@/app/lib/auth'
import { sponsorGenealogyResponse } from '@/app/lib/sponsorGenealogyResponse'
import { canReadSponsorView } from '@/app/lib/sponsorGenealogy'

export async function GET(req: NextRequest) {
  const user = await getCurrentUser()
    if (user?.role==='reseller' && await pendingActivation(user.id)) return Response.json({error:'Complete your membership activation first.'},{status:403})
  if (!user || !canReadSponsorView(user,false)) return NextResponse.json({error:'Unauthorized'},{status:401})
  try { return await sponsorGenealogyResponse(req,user.id,false) }
  catch (error) {
    console.error('[SPONSOR GENEALOGY]',error)
    return NextResponse.json({error:'Unable to load sponsor relationships. Please try again.'},{status:500})
  }
}
