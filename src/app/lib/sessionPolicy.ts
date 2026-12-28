export const rememberedSeconds = 30 * 24 * 60 * 60

export function rememberSession(user: {
  role: string
  is_staff?: boolean
  actor_id?: string
  is_admin_delegate?: boolean
}) {
  return !user.is_staff && !user.actor_id && !user.is_admin_delegate &&
    ['city', 'provincial', 'regional', 'reseller'].includes(user.role)
}
