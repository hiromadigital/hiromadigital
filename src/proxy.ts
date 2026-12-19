import {approvedToolPage,approvedToolApi,memberDestination} from '@/app/lib/approvedTools'
import {resellerToolOrigin} from '@/app/lib/toolOrigin'
import {memberPasskeyRequest} from '@/app/lib/passkeyPolicy'
import {joinOrigin,previewOrigin} from '@/app/lib/v3Stage'
import {retiredApi, retiredPage} from '@/app/lib/v3Retirement'
import { NextRequest, NextResponse } from 'next/server'
import { portalNotFoundHtml } from '@/app/lib/portalNotFound'
import { jwtVerify, type JWTPayload as JoseJWTPayload } from 'jose'
import { adminStaffPermissionForPath, firstAdminStaffRoute, firstCityStaffRoute } from '@/app/lib/staffPermissions'
import { decideMaintenanceAccess } from '@/app/lib/maintenancePolicy'
import { canDelegateAccess } from '@/app/lib/adminAccessPolicy'
import { getMaintenanceState } from '@/app/lib/maintenanceMode'
import { requestHostname, domainLoginDecision, domainLoginPath, isRoleAllowedOnHost } from '@/app/lib/portalDomain'

// ============================================================
// CONFIG
// ============================================================

const jwtSecret = process.env.JWT_SECRET

// Never fall back to a known signing key. A predictable fallback would let an
// attacker forge a valid session cookie in any environment missing JWT_SECRET.
if (!jwtSecret || jwtSecret.length < 32) {
  throw new Error('JWT_SECRET must be configured with at least 32 characters.')
}

const JWT_SECRET = new TextEncoder().encode(jwtSecret)

const COOKIE_NAME = 'hiroma_token'

// ── Routes each role is allowed to access ──
const ROLE_ROUTES: Record<string, string> = {
  admin:      '/dashboard/admin',
  regional:   '/dashboard/regional',
  provincial: '/dashboard/provincial',
  city:       '/dashboard/city',
  reseller:   '/dashboard/reseller',
}

// ── Public routes that don't need auth ──
const PUBLIC_ROUTES = ['/', '/login', '/login/member', '/login/distributor', '/login/admin', '/forgot-password', '/reset-password', '/support']

const MAINTENANCE_STATUS_ROUTE = '/api/system/maintenance'
const MAINTENANCE_PAGE = '/maintenance'
const STATIC_FILE_EXTENSION = /\.(?:avif|css|gif|ico|jpe?g|js|json|map|png|svg|txt|webmanifest|webp|woff2?|ttf)$/i

interface MaintenanceProbe {
  enabled: boolean
  unavailable: boolean
  message: string
}

async function readMaintenanceState(): Promise<MaintenanceProbe> {
  try {
    const state = await getMaintenanceState()
    return {
      enabled: state.enabled,
      unavailable: false,
      message: state.message,
    }
  } catch (error) {
    console.error('[PROXY MAINTENANCE CHECK ERROR]', error)
    // Fail closed when the authoritative setting cannot be read. Recovery
    // routes remain available so the Admin owner can diagnose and restore it.
    return {
      enabled: true,
      unavailable: true,
      message: 'Hiroma is temporarily unavailable. Please try again later.',
    }
  }
}

async function readVerifiedPayload(req: NextRequest): Promise<JoseJWTPayload | null> {
  const token = req.cookies.get(COOKIE_NAME)?.value
  if (!token) return null
  try {
    return (await jwtVerify(token, JWT_SECRET)).payload
  } catch {
    return null
  }
}

function maintenanceApiResponse(message: string) {
  return NextResponse.json(
    { error: message, maintenance: true },
    { status: 503, headers: { 'Cache-Control': 'no-store', 'Retry-After': '60' } },
  )
}

function isStaticAssetPath(pathname: string): boolean {
  if (pathname === '/loyalty-guide.mp4' || pathname === '/loyalty-guide.vtt') return true
  if (pathname.startsWith('/_next/') || pathname.startsWith('/favicon')) return true
  // Never let a dotted dynamic API/dashboard segment masquerade as a static
  // file and bypass the maintenance or authorization gates.
  return !pathname.startsWith('/api/') &&
    !pathname.startsWith('/dashboard/') &&
    STATIC_FILE_EXTENSION.test(pathname)
}

function requiredStaffPermission(pathname: string, method: string): string | null {
  if (pathname.startsWith('/dashboard/area-manager') || pathname.startsWith('/api/area-manager')) return 'area_audits'
  const adminPermission = adminStaffPermissionForPath(pathname, method)
  if (adminPermission !== null) return adminPermission
  if (pathname.startsWith('/dashboard/city/support-center') || pathname.startsWith('/dashboard/admin/support-center') || pathname.startsWith('/api/admin/support-requests') || pathname.startsWith('/api/support/tickets')) return 'support_center'
  if (pathname.startsWith('/dashboard/city/staff') || pathname.startsWith('/api/city/staff')) return '__owner_only__'
  // Staff must be able to replace their own temporary password. The handler
  // resolves the authenticated actor and never exposes the owner profile.
  if (pathname === '/api/city/profile/password') return null
  if (pathname.startsWith('/dashboard/city/profile') || pathname.startsWith('/api/city/profile')) return '__owner_only__'
  if (pathname.startsWith('/dashboard/city/resellers/register')) return 'register_reseller'
  if (pathname === '/api/city/resellers' && method !== 'GET') return 'register_reseller'
  if (pathname === '/api/city/resellers/upgrade' && method === 'PATCH') return 'register_reseller'
  if (pathname === '/api/city/resellers/check-name' && method === 'POST') return 'register_reseller'
  if (pathname === '/api/city/resellers/send-welcome-sms' && method === 'POST') return 'register_reseller'
  if (pathname.startsWith('/api/city/financial-operations')) return 'register_reseller'
  if (pathname.startsWith('/dashboard/city/top-performers') || pathname.startsWith('/api/city/top-performers')) return 'resellers'
  if (pathname.startsWith('/dashboard/city/resellers') || pathname.startsWith('/api/city/resellers')) return 'resellers'
  if (pathname.startsWith('/dashboard/city/pins') || pathname.startsWith('/api/city/pins')) return 'pins'
  if (pathname.startsWith('/dashboard/city/inventory') || pathname.startsWith('/api/city/inventory') || pathname.startsWith('/api/reward-stock-replacements')) return 'inventory'
  if (pathname === '/dashboard/city/load' || pathname === '/api/city/load') return '__owner_only__'
  if (pathname === '/api/city/orders/reseller-orders' && method === 'GET') return 'orders|pos'
  if (pathname.startsWith('/dashboard/city/orders') || pathname.startsWith('/api/city/orders') || pathname.startsWith('/api/orders/')) return 'orders'
  if (pathname.startsWith('/dashboard/city/pos/adjustments') || pathname.startsWith('/api/city/pos/adjustments')) return 'pos|pos_approve'
  if (pathname.startsWith('/dashboard/city/pos/approvals') || pathname.startsWith('/api/city/pos/approvals')) return 'pos_approve'
  if (pathname.startsWith('/dashboard/city/pos/registration-approvals') || pathname.startsWith('/api/city/pos/registration-approvals')) return 'pos_approve'
  if (pathname.startsWith('/dashboard/city/pos/shift-approvals') || pathname.startsWith('/api/city/pos/shift-approvals')) return 'pos_approve'
  if (pathname.startsWith('/api/city/pos/registration-encoding')) return 'register_reseller'
  if (pathname.startsWith('/dashboard/city/pos') || pathname.startsWith('/api/city/pos')) return 'pos'
  if (pathname.startsWith('/dashboard/city/deposits') || pathname.startsWith('/api/city/deposits')) return 'reports|deposit_submit|deposit_confirm'
  if (pathname.startsWith('/dashboard/city/reports') || pathname.startsWith('/api/city/reports')) return 'reports'
  if (pathname.startsWith('/dashboard/city/payment-methods') || pathname.startsWith('/api/payment-methods')) return 'payment_methods'
  if (pathname.startsWith('/dashboard/city/pin-requests') || pathname.startsWith('/api/pin-requests')) return 'pin_requests'
  if (pathname.startsWith('/api/city/products')) return 'inventory|orders'
  if (pathname.startsWith('/api/city/packages')) return 'register_reseller|pins|pin_requests'
  if (pathname === '/dashboard/city' || pathname.startsWith('/api/city/stats')) return 'dashboard'
  return null
}

// ============================================================
// MIDDLEWARE
// ============================================================

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl
  const loginPath = domainLoginPath(requestHostname(req))
  const loginUrl = new URL(loginPath,req.url)
  if (loginPath !== '/login') loginUrl.host = req.headers.get('host') || requestHostname(req)
  const domainDecision = domainLoginDecision(requestHostname(req),pathname)
  if (domainDecision==='not-found') {
    return new NextResponse(portalNotFoundHtml(loginPath),{status:404,headers:{'Cache-Control':'no-store','Content-Type':'text/html; charset=utf-8','X-Content-Type-Options':'nosniff'}})
  }
  if (domainDecision==='redirect') return NextResponse.redirect(loginUrl)

  // Static assets and the status probe must never recurse through the
  // maintenance check.
  if (
    pathname === MAINTENANCE_STATUS_ROUTE ||
    isStaticAssetPath(pathname)
  ) {
    return NextResponse.next()
  }

  const payload = await readVerifiedPayload(req)
  // Host-only cookies normally isolate these sessions. Also reject a valid
  // wrong-role cookie when a caller manually copies it to another domain.
  if (payload && typeof payload.role==='string' && !isRoleAllowedOnHost(requestHostname(req),payload.role) &&
    (pathname.startsWith('/dashboard') || (pathname.startsWith('/api/') && !pathname.startsWith('/api/auth/')))) {
    return pathname.startsWith('/api/')
      ? NextResponse.json({error:'This account cannot use this portal domain.'},{status:403})
      : NextResponse.redirect(loginUrl)
  }
  const isOwnerAdmin = payload?.role === 'admin' && payload.is_staff !== true && payload.is_admin_delegate !== true
  const maintenance = await readMaintenanceState()

  const maintenanceDecision = decideMaintenanceAccess({
    pathname,
    method: req.method,
    active: maintenance.enabled || maintenance.unavailable,
    isOwnerAdmin,
  })
  if (maintenanceDecision === 'block-api') {
    // Owner reads are useful for deployment verification. Every mutation,
    // including cron/webhook GETs without an owner session, remains closed.
    return maintenanceApiResponse(maintenance.message)
  }
  if (maintenanceDecision === 'redirect') {
    const url = new URL(MAINTENANCE_PAGE, req.url)
    if (maintenance.unavailable) url.searchParams.set('status', 'unavailable')
    return NextResponse.redirect(url)
  }

  if (/^\/join\/[a-z0-9_.-]{2,60}$/.test(pathname)) {
    const origin=joinOrigin()
    if(!origin)return new NextResponse(null,{status:404})
    if (req.headers.get('host')!==new URL(origin).host) return NextResponse.redirect(new URL(pathname,origin))
    return NextResponse.next({headers:{'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow'}})
  }

  // ── Allow public routes ──
  if (pathname === '/ocr/eng.traineddata.gz' || pathname === MAINTENANCE_PAGE || PUBLIC_ROUTES.includes(pathname) || pathname.startsWith('/verify/')) {
    const response = NextResponse.next()
    if (pathname === '/reset-password') {
      response.headers.set('Cache-Control', 'private, no-store')
      response.headers.set('Referrer-Policy', 'no-referrer')
      response.headers.set('X-Robots-Tag', 'noindex, nofollow')
    }
    return response
  }

  // ── Allow API routes to handle their own auth ──
  if (previewOrigin()) {
    if (retiredApi(pathname, req.method)) {
      return NextResponse.json({error:'This workflow is retired in the V3 preview.'},{status:410})
    }
    if (payload && retiredPage(pathname)) {
      return NextResponse.redirect(new URL('/dashboard/'+pathname.split('/')[2],req.url))
    }
  }

  if (typeof payload?.id === 'string' && payload.id.startsWith('v3_')) {
    if (pathname.startsWith('/dashboard/') && pathname !== '/dashboard/reseller') {
      const destination=memberDestination(pathname)
      if(destination!==pathname)return NextResponse.redirect(new URL(destination,req.url))
      if(!approvedToolPage(pathname)||payload.role!=='reseller'||payload.is_staff||
        !resellerToolOrigin(req.headers.get('host'),req.method,req.headers.get('origin'))||
        !await (await import('@/app/lib/approvedReseller')).isApprovedReseller(payload.id))
        return NextResponse.redirect(new URL('/dashboard/reseller',req.url))
    }
    if (pathname.startsWith('/api/') && !['/api/auth/me','/api/auth/logout','/api/auth/login','/api/v3/preview-orders','/api/v3/affiliate-history','/api/v3/member-notifications','/api/v3/verification'].includes(pathname)
      && !approvedToolApi(pathname,req.method)
      // Public login recovery must also work when the browser retains a member cookie.
      && !(pathname === '/api/auth/member-recovery' && req.method === 'POST')
      && !memberPasskeyRequest(pathname,req.method)
      && !(req.method === 'GET' && /^\/api\/public\/member-verification\/HRM-\d{4}-\d{6}$/.test(pathname))
      && !pathname.startsWith('/api/auth/join/'))
      return NextResponse.json({error:'This feature is unavailable for this membership.'},{status:403})
  }
  if (pathname.startsWith('/api/') && requiredStaffPermission(pathname, req.method) === null) {
    const requestHeaders = new Headers(req.headers)
    requestHeaders.set('x-hiroma-request-path', pathname)
    requestHeaders.set('x-hiroma-request-method', req.method)
    requestHeaders.delete('x-hiroma-staff-permission')
    return NextResponse.next({ request: { headers: requestHeaders } })
  }

  // ── Allow static files ──
  if (
    isStaticAssetPath(pathname)
  ) {
    return NextResponse.next()
  }

  // ── Check for auth cookie ──
  const token = req.cookies.get(COOKIE_NAME)?.value

  if (!token) {
    if (pathname.startsWith('/api/')) {
      return NextResponse.json({ error: 'Your session has expired. Please sign in again.' }, { status: 401 })
    }
    return NextResponse.redirect(loginUrl)
  }

  // ── Verify JWT token ──
  try {
    const { payload } = await jwtVerify(token, JWT_SECRET)
    const role = payload.role as string

    if (!role) {
      if (pathname.startsWith('/api/')) {
        return NextResponse.json({ error: 'Your session is invalid. Please sign in again.' }, { status: 401 })
      }
      return NextResponse.redirect(loginUrl)
    }

    // Keep operational reseller registrations out of the Admin channel. The
    // API enforces the same policy; this redirect also removes the legacy form
    // from normal and direct-link navigation without affecting City/Branch.
    if (role === 'admin' && pathname.startsWith('/dashboard/admin/resellers/register')) {
      return NextResponse.redirect(new URL('/dashboard/admin/resellers', req.url))
    }

    if (payload.is_admin_delegate === true && !canDelegateAccess(pathname, req.method)) {
      if (pathname.startsWith('/api/')) return NextResponse.json({ error: 'This admin role cannot make direct changes or manage accounts.' }, { status: 403 })
      return NextResponse.redirect(new URL('/dashboard/admin', req.url))
    }

    if (payload.is_staff === true) {
      if (payload.staff_type === 'area_manager' && pathname.startsWith('/dashboard/') && !pathname.startsWith('/dashboard/area-manager')) {
        return NextResponse.redirect(new URL('/dashboard/area-manager', req.url))
      }
      const requiredPermission = requiredStaffPermission(pathname, req.method)
      const permissions = Array.isArray(payload.permissions) ? payload.permissions : []
      const hasPermission = !requiredPermission || requiredPermission.split('|').some((permission) => permissions.includes(permission))
      if (requiredPermission === '__owner_only__') {
        if (pathname.startsWith('/api/')) {
          return NextResponse.json({ error: 'Your staff account does not have permission for this action.' }, { status: 403 })
        }
        const fallback = role === 'admin' ? firstAdminStaffRoute(permissions) : firstCityStaffRoute(permissions)
        return NextResponse.redirect(new URL(fallback, req.url))
      }
      // Staff permissions are reloaded from the database by getCurrentUser on
      // every mapped API request. Proxy remains the optimistic navigation gate;
      // the route-side check makes removals and deactivation immediate.
      if (role !== 'admin' && !hasPermission) {
        if (pathname.startsWith('/api/')) return NextResponse.json({ error: 'Your staff account does not have permission for this action.' }, { status: 403 })
        return NextResponse.redirect(new URL(firstCityStaffRoute(permissions), req.url))
      }
    }

    if (pathname.startsWith('/api/')) {
      const requestHeaders = new Headers(req.headers)
    requestHeaders.set('x-hiroma-request-path', pathname)
    requestHeaders.set('x-hiroma-request-method', req.method)
      const requiredPermission = requiredStaffPermission(pathname, req.method)
      requestHeaders.delete('x-hiroma-staff-permission')
      if (payload.is_staff === true && requiredPermission) {
        requestHeaders.set('x-hiroma-staff-permission', requiredPermission)
      }
      return NextResponse.next({ request: { headers: requestHeaders } })
    }

    const allowedRoute = ROLE_ROUTES[role]

    // ── If accessing /dashboard root, redirect to role dashboard ──
    if (pathname === '/dashboard') {
      return NextResponse.redirect(new URL(allowedRoute, req.url))
    }

    // ── Block access to other role dashboards ──
    if (pathname.startsWith('/dashboard/')) {
      if (role === 'staff' && payload.is_staff === true && pathname.startsWith('/dashboard/city/support-center') && Array.isArray(payload.permissions) && payload.permissions.includes('support_center')) {
        return NextResponse.next()
      }
      const isDashboardAllowed = pathname.startsWith(allowedRoute)

      // Admin can access everything
      if (role === 'admin') {
        return NextResponse.next()
      }

      if (!isDashboardAllowed) {
        return NextResponse.redirect(new URL(allowedRoute, req.url))
      }
    }

    return NextResponse.next()
  } catch {
    // ── Invalid or expired token ──
    const response = pathname.startsWith('/api/')
      ? NextResponse.json({ error: 'Your session has expired. Please sign in again.' }, { status: 401 })
      : NextResponse.redirect(loginUrl)
    response.cookies.delete(COOKIE_NAME)
    return response
  }
}

// ============================================================
// MATCHER — which routes this middleware runs on
// ============================================================

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|hiroma-logo.jpg).*)',
  ],
}
