import { NextResponse } from 'next/server'
import { getCurrentUser } from '@/app/lib/auth'
import prisma from '@/app/lib/prisma'

async function getOwner() {
  const user = await getCurrentUser()
  return user?.role === 'admin' && !user.is_staff && !user.is_admin_delegate &&
    (!user.actor_id || user.actor_id === user.id)
}

export async function GET() {
  if (!await getOwner()) return NextResponse.json({ error: 'Admin owner access is required.' }, { status: 403 })
  const [policy] = await prisma.$queryRaw<{ levels: number; migrated: boolean }[]>`
    SELECT public.unilevel_level_count() AS levels,
      EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='public.unilevel_inventory_earmarks'::regclass
        AND attname='pesos_per_level' AND NOT attisdropped) AS migrated
  `
  return NextResponse.json({ levels: policy.levels, amountPerLevel: policy.migrated ? 2 : 1, editable: false }, {
    headers: { 'Cache-Control': 'no-store' },
  })
}
