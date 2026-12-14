import { NextRequest, NextResponse } from 'next/server'
import { withAdminActivity } from '@/app/lib/adminActivity'
import { getCurrentUser } from '@/app/lib/auth'
import { isAdminOwner } from '@/app/lib/adminAccessPolicy'
import { getCompensationRetirement, COMPENSATION_RETIREMENT_MIGRATION } from '@/app/lib/compensationRetirement'
import prisma from '@/app/lib/prisma'

const headers = { 'Cache-Control': 'no-store' }
export async function GET() {
  if (!isAdminOwner(await getCurrentUser())) return NextResponse.json({ error: 'Admin owner access is required.' }, { status: 403, headers })
  const retirement = await getCompensationRetirement(prisma)
  if (!retirement.ready || !retirement.active) return NextResponse.json({ error: `Product-based compensation retirement is pending. Apply the approved migration ${COMPENSATION_RETIREMENT_MIGRATION} with the matching application.` }, { status: 503, headers })
  const [retained] = await prisma.$queryRaw<{ registrations: number; direct_amount: string; binary_amount: string }[]>`
    SELECT count(*) FILTER(WHERE direct_amount>0 OR binary_amount>0)::int AS registrations,
      COALESCE(sum(direct_amount),0)::text AS direct_amount,COALESCE(sum(binary_amount),0)::text AS binary_amount
    FROM public.registration_bonus_retentions
  `
  return NextResponse.json({ retirement, retained, direct_referral_enabled: false, package_binary_enabled: false, pu_per_leg: 1 }, { headers })
}

export async function PATCH(req: NextRequest) {
  return withAdminActivity(req,async()=>{
    if (!isAdminOwner(await getCurrentUser())) return NextResponse.json({ error: 'Admin owner access is required.' }, { status: 403, headers })
    return NextResponse.json({ error: 'Registration bonuses are retired. Ordinary ON/OFF changes are no longer available.' }, { status: 410, headers })
  })
}
