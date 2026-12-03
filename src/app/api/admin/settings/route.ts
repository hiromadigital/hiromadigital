import { withAdminActivity } from '@/app/lib/adminActivity'
import { NextRequest, NextResponse } from 'next/server'
import { getCurrentUser } from '@/app/lib/auth'
import prisma from '@/app/lib/prisma'
import { createRequiredAuditLog, getClientInfo } from '@/app/lib/auditLog'
import { DEFAULT_MINIMUM_PAYOUT, DEFAULT_PAYOUT_CUTOFF_DAYS, validatePayoutSchedule } from '@/app/lib/payoutSchedule'

// Default cutoff days if not set
export const DEFAULT_CUTOFF_DAYS = DEFAULT_PAYOUT_CUTOFF_DAYS // 31 = last day of month

// ── Helper: get cutoff days from DB ──
export async function getCutoffDays(): Promise<number[]> {
  try {
    const rows = await prisma.$queryRaw<{ value: string }[]>`
      SELECT value FROM system_settings WHERE key = 'payout_cutoff_days' LIMIT 1
    `
    if (!rows || rows.length === 0) return DEFAULT_CUTOFF_DAYS
    return rows[0].value.split(',').map(Number).filter(Boolean).sort((a, b) => a - b)
  } catch (e) {
    console.error('[SETTINGS] getCutoffDays failed:', e)
    return DEFAULT_CUTOFF_DAYS
  }
}

// ── Helper: get payout date map { cutoffDay -> payoutDay }
// Stored as JSON string e.g. {"15":"18","31":"3"}
// payoutDay > 28 means next month when cutoff is end of month
export async function getPayoutDateMap(): Promise<Record<string, string>> {
  try {
    const rows = await prisma.$queryRaw<{ value: string }[]>`
      SELECT value FROM system_settings WHERE key = 'payout_date_map' LIMIT 1
    `
    if (!rows || rows.length === 0) return { '15': '18', '31': '3' }
    return JSON.parse(rows[0].value)
  } catch (e) {
    console.error('[SETTINGS] getPayoutDateMap failed:', e)
    return { '15': '18', '31': '3' }
  }
}

// ── Helper: compute next cutoff date from today ──
export function getNextCutoffDate(cutoffDays: number[]): Date {
  const now   = new Date()
  const today = now.getDate()
  const year  = now.getFullYear()
  const month = now.getMonth()

  for (const day of cutoffDays) {
    const actualDay = day === 31
      ? new Date(year, month + 1, 0).getDate()
      : day
    if (today <= actualDay) {
      return new Date(year, month, actualDay)
    }
  }

  const firstDay = cutoffDays[0] === 31
    ? new Date(year, month + 2, 0).getDate()
    : cutoffDays[0]
  return new Date(year, month + 1, firstDay)
}

// ── Helper: compute payout date from cutoff date ──
export function getPayoutDateFromCutoff(cutoffDate: Date, payoutDateMap: Record<string, string>, cutoffDays: number[]): Date {
  const cutoffDay   = cutoffDate.getDate()
  const cutoffMonth = cutoffDate.getMonth()
  const cutoffYear  = cutoffDate.getFullYear()
  const lastDayOfMonth = new Date(cutoffYear, cutoffMonth + 1, 0).getDate()

  // Find matching cutoff key (31 means last day)
  const mapKey = cutoffDays.find((d) => {
    const actual = d === 31 ? lastDayOfMonth : d
    return actual === cutoffDay
  })

  const payoutDayStr = mapKey ? payoutDateMap[String(mapKey)] : null
  const payoutDay    = payoutDayStr ? parseInt(payoutDayStr) : null

  if (!payoutDay) {
    // Default: 2 days after cutoff
    const d = new Date(cutoffDate)
    d.setDate(d.getDate() + 2)
    return d
  }

  // If payout day <= cutoff day, it's next month
  if (payoutDay <= cutoffDay) {
    return new Date(cutoffYear, cutoffMonth + 1, payoutDay)
  }
  return new Date(cutoffYear, cutoffMonth, payoutDay)
}

// ── GET all settings ──
export async function GET(req: NextRequest) {
  try {
    const user = await getCurrentUser()
    if (!user || user.role !== 'admin') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const rows = await prisma.$queryRaw<{ key: string; value: string }[]>`
      SELECT key, value FROM system_settings
    `
    const map: Record<string, string> = {}
    rows.forEach((s) => { map[s.key] = s.value })

    return NextResponse.json({
      payout_cutoff_days: map['payout_cutoff_days'] || '15,31',
      payout_date_map:    map['payout_date_map']    || '{"15":"18","31":"3"}',
      minimum_payout_amount: map['minimum_payout_amount'] || String(DEFAULT_MINIMUM_PAYOUT),
      pu_reset_month:     map['pu_reset_month']     || '3',
      pu_reset_day:       map['pu_reset_day']       || '1',
    })
  } catch (error) {
    console.error('[ADMIN SETTINGS GET ERROR]', error)
    return NextResponse.json({ error: 'Something went wrong.' }, { status: 500 })
  }
}

// ── PATCH update settings ──
export async function PATCH(req: NextRequest) {
  return withAdminActivity(req, async () => {
  try {
    const user = await getCurrentUser()
    if (!user || user.role !== 'admin') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const { payout_cutoff_days, payout_date_map, minimum_payout_amount, pu_reset_month, pu_reset_day } = await req.json()

    const updates: Record<string, string> = {}
    if (payout_cutoff_days !== undefined) updates.payout_cutoff_days = String(payout_cutoff_days)
    if (payout_date_map !== undefined) {
      try { updates.payout_date_map = JSON.stringify(typeof payout_date_map === 'string' ? JSON.parse(payout_date_map) : payout_date_map) }
      catch { return NextResponse.json({ error: 'Invalid payout date map.' }, { status: 400 }) }
    }
    if (minimum_payout_amount !== undefined) {
      const amount = Number(minimum_payout_amount)
      if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000 || Math.abs(amount * 100 - Math.round(amount * 100)) > 1e-7) {
        return NextResponse.json({ error: 'Minimum payout must be a valid amount from ₱0.01 to ₱1,000,000.00.' }, { status: 400 })
      }
      updates.minimum_payout_amount = amount.toFixed(2)
    }
    for (const [key, value, max] of [['pu_reset_month', pu_reset_month, 12], ['pu_reset_day', pu_reset_day, 31]] as const) {
      if (value !== undefined) {
        const number = Number(value)
        if (!Number.isInteger(number) || number < 1 || number > max) return NextResponse.json({ error: `Invalid ${key}.` }, { status: 400 })
        updates[key] = String(number)
      }
    }
    if (Object.keys(updates).length === 0) return NextResponse.json({ error: 'No settings supplied.' }, { status: 400 })
    const result = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('admin-system-settings'))`
      const rows = await tx.systemSetting.findMany({ where: { key: { in: Object.keys(updates).concat(['payout_cutoff_days', 'payout_date_map']) } } })
      const before = Object.fromEntries(rows.map(row => [row.key, row.value]))
      if ('payout_cutoff_days' in updates || 'payout_date_map' in updates) {
        try {
          validatePayoutSchedule(
            (updates.payout_cutoff_days ?? before.payout_cutoff_days ?? '15,31').split(',').map(Number),
            JSON.parse(updates.payout_date_map ?? before.payout_date_map ?? '{"15":"18","31":"3"}'),
          )
        } catch (error) { return { error: error instanceof Error ? error.message : 'Invalid payout schedule.' } }
      }
      for (const [key, value] of Object.entries(updates)) {
        await tx.systemSetting.upsert({ where: { key }, create: { key, value, updated_by: user.id }, update: { value, updated_by: user.id, updated_at: new Date() } })
      }
      await createRequiredAuditLog(tx, {
        user_id: user.id, user_name: user.full_name, user_role: 'admin',
        activity_type: 'system_settings_updated', category: 'admin', description: 'Updated system settings.',
        metadata: { target_type: 'system_settings', before: Object.fromEntries(Object.keys(updates).map(key => [key, before[key] ?? null])), after: updates },
        status: 'completed', risk_level: 'high', ...getClientInfo(req),
      })
      return { error: null }
    })
    if (result.error) return NextResponse.json({ error: result.error }, { status: 400 })

        return NextResponse.json({ success: true, message: 'Settings updated.' })
  } catch (error) {
    console.error('[ADMIN SETTINGS PATCH ERROR]', error)
    return NextResponse.json({ error: 'Something went wrong.' }, { status: 500 })
  }

  })
}

export async function getMinimumPayoutAmount(): Promise<number> {
  const setting = await prisma.systemSetting.findUnique({ where: { key: 'minimum_payout_amount' } })
  const amount = Number(setting?.value)
  return Number.isFinite(amount) && amount > 0 ? amount : DEFAULT_MINIMUM_PAYOUT
}
