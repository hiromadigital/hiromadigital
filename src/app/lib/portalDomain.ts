import { isRoleAllowedInPortal, type LoginPortal } from './loginPortal'
import type { UserRole } from './auth'

const DOMAIN_PORTALS = new Map<string, LoginPortal>([
  ['portal.hiromadigital.com','member'],
  ['distributor.hiromadigital.com','distributor'],
  ['admin.hiromadigital.com','admin'],
])

export function requestHostname(request: {headers: Pick<Headers,'get'>;nextUrl:{hostname:string}}): string {
  // Next's local request URL may use localhost even when the actual Host is a
  // dedicated domain. Forwarded-host headers are deliberately not consulted.
  const host = request.headers.get('host')
  if (!host) return request.nextUrl.hostname
  try {
    const url = new URL(`http://${host}`)
    if (url.username || url.password || url.pathname!=='/' || url.search || url.hash) return ''
    return url.hostname
  } catch { return '' }
}

/** Match only actual URL hostnames, never caller-supplied forwarding headers. */
export function portalForHostname(hostname: string): LoginPortal | null {
  return DOMAIN_PORTALS.get(hostname.toLowerCase().replace(/\.$/,'')) ?? null
}
export function domainLoginPath(hostname: string): string {
  const portal = portalForHostname(hostname)
  return portal ? `/login/${portal}` : '/login'
}
export function domainLoginDecision(hostname: string, pathname: string): 'allow'|'redirect'|'not-found' {
  const portal = portalForHostname(hostname)
  if (!portal) return 'allow' // Localhost, previews and the existing app alias retain compatibility.
  const path = pathname.length>1 ? pathname.replace(/\/$/,'') : pathname
  if (path==='/' || path==='/login') return 'redirect'
  if (path.startsWith('/login/') && path!==`/login/${portal}`) return 'not-found'
  return 'allow'
}
export function isPortalAllowedOnHost(hostname: string, requestedPortal: unknown): boolean {
  const portal = portalForHostname(hostname)
  return !portal || requestedPortal===portal
}
export function isRoleAllowedOnHost(hostname: string, role: string): boolean {
  const portal = portalForHostname(hostname)
  return !portal || isRoleAllowedInPortal(role as UserRole,portal)
}
