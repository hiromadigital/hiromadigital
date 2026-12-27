import { NextResponse } from 'next/server'
import { getCurrentUser } from '@/app/lib/auth'
import prisma from '@/app/lib/prisma'

export async function GET() {
  try {
    const user = await getCurrentUser()
    if (!user || user.role !== 'admin' || user.is_staff || user.is_admin_delegate || user.actor_id) {
      return NextResponse.json({}, {status:403})
    }

    const [summary] = await prisma.$queryRaw<{reseller:number;loyalty:number;amount:number}[]>`
      SELECT r.n AS reseller,l.n AS loyalty,(r.total+l.total)::float8 AS amount
      FROM (SELECT count(*)::int n,coalesce(sum(amount),0) total FROM payouts WHERE status='pending') r
      CROSS JOIN (SELECT count(*)::int n,coalesce(sum(amount),0) total FROM v3_withdrawals WHERE state='pending') l`
    return NextResponse.json({...summary,count:summary.reseller+summary.loyalty},
      {headers:{'Cache-Control':'private, no-store'}})
  } catch (error) {
    console.error('[PENDING COUNT ERROR]', error)
    return NextResponse.json({}, {status:503})
  }
}