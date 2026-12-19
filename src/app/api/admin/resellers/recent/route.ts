import { adminMemberGroups } from '@/app/lib/adminMemberGroups'
import { NextRequest, NextResponse } from 'next/server'
import { getCurrentUser } from '@/app/lib/auth'
import prisma from '@/app/lib/prisma'
import { getDashboardPeriod } from '@/app/lib/dashboardPeriod'

export async function GET(req: NextRequest) {
  try {
    const user = await getCurrentUser()
    if (!user || user.role !== 'admin') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    let period
    try {
      period = getDashboardPeriod(req.nextUrl.searchParams)
    } catch (error) {
      return NextResponse.json(
        { error: error instanceof Error ? error.message : 'Invalid dashboard period.' },
        { status: 400 },
      )
    }

    const {sellers} = await adminMemberGroups(prisma)
    const resellers = await prisma.user.findMany({
      where: {
        ...sellers,
        created_at: { gte: period.start, lt: period.end },
      },
      orderBy: { created_at: 'desc' },
      take: 8,
      select: {
        id: true,
        full_name: true,
        username: true,
        address: true,
        created_at: true,
        status: true,
        reseller_profile: {
          select: {
            package: {
              select: { name: true },
            },
          },
        },
      },
    })

    return NextResponse.json({ resellers })
  } catch (error) {
    console.error('[RECENT RESELLERS ERROR]', error)
    return NextResponse.json(
      { error: 'Something went wrong.' },
      { status: 500 }
    )
  }
}
