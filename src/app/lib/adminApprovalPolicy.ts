import { validatePayoutSchedule } from './payoutSchedule'

export const APPROVAL_ACTIONS = ['product_create', 'product_update', 'product_archive', 'settings_update'] as const
export type ApprovalAction = typeof APPROVAL_ACTIONS[number]
export const SETTING_KEYS = ['payout_cutoff_days', 'payout_date_map', 'minimum_payout_amount', 'pu_reset_month', 'pu_reset_day'] as const
export const PRODUCT_FIELDS = ['name', 'barcode', 'description', 'type', 'price', 'cost_price', 'regional_price', 'provincial_price', 'city_price', 'branch_price', 'reseller_price', 'image_url', 'is_active', 'pu_value', 'binary_eligible'] as const
export type ChangeValues = Record<string, string | number | boolean | null>
export type ApprovalPrincipal = { role: string; id: string; actor_id?: string; is_staff?: boolean; is_admin_delegate?: boolean; admin_access_role?: string }

export class ApprovalError extends Error {
  constructor(message: string, public status = 400) { super(message) }
}
export function approvalActor(user: ApprovalPrincipal) { return user.is_admin_delegate ? user.actor_id : user.id }
export function canSubmitApproval(user: ApprovalPrincipal) {
  return user.role === 'admin' && !user.is_staff && (!user.is_admin_delegate || user.admin_access_role === 'maker')
}
export function canReviewApproval(user: ApprovalPrincipal, makerId: string) {
  return user.role === 'admin' && !user.is_staff && approvalActor(user) !== makerId && (!user.is_admin_delegate || user.admin_access_role === 'approver')
}
export function sameApprovalValues(a: unknown, b: unknown): boolean {
  function stable(value: unknown): string {
    if (value && typeof value === 'object' && !Array.isArray(value)) return JSON.stringify(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([k,v]) => [k, stable(v)]))
    return JSON.stringify(value)
  }
  return stable(a) === stable(b)
}
function fail(message: string): never { throw new ApprovalError(message) }
function money(value: unknown, key: string) {
  if ((typeof value !== 'string' && typeof value !== 'number') || String(value).trim() === '') return fail(`Enter a valid ${key}.`)
  const n = Number(value)
  if (!Number.isFinite(n) || n < 0 || n > 99_999_999.99 || Math.abs(n * 100 - Math.round(n * 100)) > 1e-6) return fail(`${key} must be a nonnegative amount with at most two decimals.`)
  return n.toFixed(2)
}
export function normalizeProduct(input: unknown, create = false): ChangeValues {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return fail('Product values are required.')
  const values = input as Record<string, unknown>
  const out: ChangeValues = {}
  if (Object.keys(values).some(key => !(PRODUCT_FIELDS as readonly string[]).includes(key))) return fail('Unsupported product field.')
  for (const [key, value] of Object.entries(values)) {
    if (['price','cost_price','regional_price','provincial_price','city_price','branch_price','reseller_price'].includes(key)) out[key] = money(value, key)
    else if (key === 'pu_value') {
      const n = Number(value)
      if ((typeof value !== 'number' && typeof value !== 'string') || String(value).trim() === '' || !Number.isInteger(n) || n < 0 || n > 2_147_483_647) return fail('PU value must be a nonnegative whole number.')
      out[key] = n
    } else if (key === 'is_active' || key === 'binary_eligible') {
      if (typeof value !== 'boolean') return fail(`${key} must be true or false.`)
      out[key] = value
    } else if (key === 'type') {
      if (value !== 'physical' && value !== 'digital') return fail('Choose physical or digital.')
      out[key] = value
    } else {
      if (value !== null && typeof value !== 'string') return fail(`Invalid ${key}.`)
      const text = String(value ?? '').trim()
      if (text.length > (key === 'description' ? 5000 : key === 'image_url' ? 2000 : 200)) return fail(`${key} is too long.`)
      if (key === 'name' && !text) return fail('Product name is required.')
      if (key === 'barcode' && text && !/^[A-Z0-9][A-Z0-9._-]{3,63}$/i.test(text)) return fail('Barcode must contain 4–64 letters, numbers, dots, dashes or underscores.')
      if (key === 'image_url' && text && !(text.startsWith('/') && !text.startsWith('//')) && !/^https:\/\//i.test(text)) return fail('Image URL must use HTTPS or a local path.')
      out[key] = text ? (key === 'barcode' ? text.toUpperCase() : text) : null
    }
  }
  if (create) {
    if (!out.name || !out.type || !out.price || !out.reseller_price) return fail('Name, type, SRP and reseller price are required.')
    return { barcode: null, description: null, image_url: null, cost_price: '0.00', regional_price: '0.00', provincial_price: '0.00', city_price: '0.00', branch_price: '0.00', pu_value: 0, binary_eligible: true, is_active: true, ...out }
  }
  if (!Object.keys(out).length) return fail('Supply at least one product change.')
  return out
}
export function productSnapshot(row: Record<string, unknown>): ChangeValues {
  return Object.fromEntries(PRODUCT_FIELDS.map(key => [key, ['price','cost_price','regional_price','provincial_price','city_price','branch_price','reseller_price'].includes(key) ? Number(row[key]).toFixed(2) : row[key] ?? null])) as ChangeValues
}
export function normalizeSettings(input: unknown, before: ChangeValues): ChangeValues {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return fail('Setting values are required.')
  const values = input as Record<string, unknown>
  if (!Object.keys(values).length || Object.keys(values).some(k => !(SETTING_KEYS as readonly string[]).includes(k))) return fail('Unsupported or empty settings change.')
  const out: ChangeValues = {}
  for (const [key,value] of Object.entries(values)) {
    if (key === 'minimum_payout_amount') {
      const amount = money(value,key)
      if (Number(amount) <= 0 || Number(amount) > 1_000_000) return fail('Minimum payout must be from 0.01 to 1,000,000.')
      out[key] = amount
    } else if (key === 'pu_reset_day' || key === 'pu_reset_month') {
      if ((typeof value !== 'string' && typeof value !== 'number') || String(value).trim()==='') return fail(`Invalid ${key}.`)
      const n = Number(value)
      if (!Number.isInteger(n) || n < 1 || n > (key === 'pu_reset_month' ? 12 : 31)) return fail(`Invalid ${key}.`)
      out[key] = String(n)
    } else {
      if (typeof value !== 'string' || value.length > 1000) return fail(`Invalid ${key}.`)
      out[key] = value.trim()
    }
  }
  try {
    const valid = validatePayoutSchedule(String(out.payout_cutoff_days ?? before.payout_cutoff_days ?? '15,31').split(',').map(Number), JSON.parse(String(out.payout_date_map ?? before.payout_date_map ?? '{"15":"18","31":"3"}')))
    if ('payout_cutoff_days' in out) out.payout_cutoff_days = valid.cutoffDays.join(',')
    if ('payout_date_map' in out) out.payout_date_map = JSON.stringify(valid.payoutDateMap)
  } catch (error) { return fail(error instanceof Error ? error.message : 'Invalid payout schedule.') }
  return out
}
