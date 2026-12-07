import { NextRequest, NextResponse } from 'next/server'
import { getCurrentUser } from '@/app/lib/auth'
import { sponsorGenealogyResponse } from '@/app/lib/sponsorGenealogyResponse'
import { canReadSponsorView } from '@/app/lib/sponsorGenealogy'

export async function GET(req: NextRequest) {
  const user = await getCurrentUser()
  if (!user || user.role !== 'admin') return NextResponse.json({error:'Unauthorized'},{status:401})
  if (!canReadSponsorView(user,true)) {
    return NextResponse.json({error:'Forbidden'},{status:403})
  }
  try { return await sponsorGenealogyResponse(req,user.id,true) }
  catch (error) {
    console.error('[ADMIN SPONSOR GENEALOGY]',error)
    return NextResponse.json({error:'Unable to load sponsor relationships. Please try again.'},{status:500})
  }
}
