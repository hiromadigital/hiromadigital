import { ADMIN_STAFF_MODULES, adminStaffPermissionForPath } from './staffPermissions'

export const ADMIN_ACCESS_ROLES = [
  { key: 'viewer', label: 'Viewer', description: 'Read dashboards, reports and activity logs.' },
  { key: 'maker', label: 'Maker', description: 'Submits Product and System Settings changes for independent approval. Direct changes are blocked.' },
  { key: 'approver', label: 'Approver', description: 'Approves or rejects another admin’s Product and System Settings requests. Cannot approve their own requests.' },
] as const
export type AdminAccessRole = typeof ADMIN_ACCESS_ROLES[number]['key']
export const ADMIN_VIEW_PERMISSIONS = ADMIN_STAFF_MODULES.map(({ key }) => `${key}:view`)
export const isAdminAccessRole = (role: unknown): role is AdminAccessRole => ADMIN_ACCESS_ROLES.some(item => item.key === role)

export function isAdminOwner(user: { role: string; is_staff?: boolean; is_admin_delegate?: boolean } | null | undefined) {
  return Boolean(user?.role === 'admin' && !user.is_staff && !user.is_admin_delegate)
}

export function canDelegateAccess(path: string | undefined, method: string): boolean {
  if (!path) return false
  // The handler checks the fresh role, owner, and independent actor before any write.
  if (path === '/api/admin/change-requests' && ['GET','POST','PATCH'].includes(method)) return true
  if (path === '/dashboard/admin/change-requests' && method === 'GET') return true
  // Authentication includes logout and credential self-service. Each handler enforces its own actor checks.
  if (path === '/api/auth/me' && method === 'GET') return true
  if (path === '/api/auth/logout' && method === 'POST') return true
  if (path === '/api/admin/account-security' && method === 'PATCH') return true
  if (path === '/dashboard/admin/account-security' && method === 'GET') return true
  if (method !== 'GET' && method !== 'HEAD') return false
  const required = adminStaffPermissionForPath(path, method)
  if (path.startsWith('/dashboard/admin') || path.startsWith('/api/admin')) {
    return required !== '__owner_only__' && required !== null && ADMIN_VIEW_PERMISSIONS.includes(required)
  }
  return ['/api/payment-methods', '/api/pin-requests', '/api/pin-transfers'].some(prefix => path === prefix || path.startsWith(prefix + '/'))
}
