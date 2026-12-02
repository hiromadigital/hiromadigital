import type { JWTPayload } from './auth'

export function adminActorMetadata(user: JWTPayload) {
  return {
    actor_id: (user.is_staff || user.is_admin_delegate) ? user.actor_id : user.id,
    actor_name: (user.is_staff || user.is_admin_delegate) ? user.actor_name || user.full_name : user.full_name,
    actor_username: (user.is_staff || user.is_admin_delegate) ? user.actor_username || user.username : user.username,
    actor_role: user.is_staff ? 'staff' : user.admin_access_role || user.role,
    owner_id: (user.is_staff || user.is_admin_delegate) ? user.owner_id || user.id : user.id,
    effective_role: user.role,
  }
}

// Audit records must never retain authentication material, even in nested snapshots.
export function redactAuditMetadata(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString()
  if (value && typeof value === 'object' && 'toJSON' in value && typeof value.toJSON === 'function') return redactAuditMetadata(value.toJSON())
  if (Array.isArray(value)) return value.map(redactAuditMetadata)
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, child]) => [
      key, (/password|passwd|secret|token|authorization|cookie|credential|private.?key/i.test(key) || /^(pin|security_?pin|two_factor_pin(_hash)?|current_pin|new_pin|confirm_pin)$/i.test(key))
        ? '[REDACTED]' : redactAuditMetadata(child),
    ]))
  }
  return value
}

export function auditDateRange(from: string, to: string) {
  const parse = (day: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error('Invalid date range.')
    const utc = new Date(day + 'T00:00:00Z')
    if (!Number.isFinite(utc.getTime()) || utc.toISOString().slice(0, 10) !== day) throw new Error('Invalid date range.')
    return new Date(utc.getTime() - 8 * 60 * 60 * 1000)
  }
  const start = parse(from), end = new Date(parse(to).getTime() + 86400000)
  if (end <= start) throw new Error('Invalid date range.')
  return { start, end }
}

export function auditCsvCell(value: unknown): string {
  const text = String(value ?? '')
  return '"' + (/^[\s]*[=+@-]/.test(text) ? "'" + text : text).replace(/"/g, '""') + '"'
}
