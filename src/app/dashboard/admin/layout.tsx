'use client'

import { useNetworkMenu } from './useNetworkMenu'
import {useStarterCount} from '@/app/components/StarterQueue'
import {retiredPage} from '@/app/lib/v3Retirement'
import { useState, useEffect } from 'react'
import {PayoutContext,usePendingPayouts} from './payouts/PendingPayouts'
import NotificationBell from '@/app/components/ui/NotificationBell'
import Link from 'next/link'
import Image from 'next/image'
import { usePathname, useRouter } from 'next/navigation'
import { canDelegateAccess } from '@/app/lib/adminAccessPolicy'
import { useAutoLogout } from '@/app/hooks/useAutoLogout'
import {
  adminStaffPermissionForPath,
  firstAdminStaffRoute,
} from '@/app/lib/staffPermissions'

const navItems = [
  {
    section: 'Main',
    items: [
      { label: 'Dashboard', href: '/dashboard/admin', icon: '📊' },
      {
        label: 'Distributors',
        href: '/dashboard/admin/distributors',
        icon: '🗺️',
      },
      { label: 'Branches', href: '/dashboard/admin/branches', icon: '🏢' },
      { label: 'Reseller Upgrades', href: '/dashboard/admin/upgrades', icon: '★' },
      { label: 'KYC Requests', href: '/dashboard/admin/member-kyc', icon: '🪪' },
      { label: 'Payouts', href: '/dashboard/admin/payouts', icon: '💸' },
      {
        label: 'Payment Methods',
        href: '/dashboard/admin/payment-methods',
        icon: '💳',
      },
      { label: 'Loyalty Members', href: '/dashboard/admin/loyalty-members', icon: '💳' },
      { label: 'Resellers', href: '/dashboard/admin/resellers', icon: '👥' },
      { label: 'Reseller Minimum', href: '/dashboard/admin/reseller-settings', icon: '⚙' },
      {
        label: 'Top Performers',
        href: '/dashboard/admin/top-performers',
        icon: '🏆',
      },
    ],
  },
  {
    section: 'Network',
    items: [
      { label: 'Team Structure', href: '/dashboard/admin/network', icon: '🌳' },
    ],
  },
  {
    section: 'Catalog',
    items: [
      { label: 'Products', href: '/dashboard/admin/products', icon: '🧴' },
      {
        label: 'Bonuses',
        icon: '📊',
        children: [
          { label: 'Product Matching Rewards', href: '/dashboard/admin/bonuses' },
          { label: 'Team Sales Commission', href: '/dashboard/admin/bonuses/unilevel' },
        ],
      },
      { label: 'Ranks', href: '/dashboard/admin/ranks', icon: '🏅' },
      { label: 'Packages', href: '/dashboard/admin/packages', icon: '📦' },
      { label: 'PIN Manager', href: '/dashboard/admin/pins', icon: '🔑' },
      { label: 'Inventory', href: '/dashboard/admin/inventory', icon: '🏭' },
    ],
  },
  {
    section: 'Finance',
    items: [
      { label: 'Sogod HQ', href: '/dashboard/admin/headquarters', icon: '◆' },
      { label: 'Orders', href: '/dashboard/admin/orders', icon: '🛒' },
      { label: 'Load Management', href: '/dashboard/admin/load', icon: '💳' },

        { label: 'Loyalty payment review', href: '/dashboard/admin/loyalty-wallet', icon: '🧾' },
      {
        label: 'PIN Requests',
        href: '/dashboard/admin/pin-requests',
        icon: '🔑',
      },
      {
        label: 'Commissions',
        href: '/dashboard/admin/commissions',
        icon: '💰',
      },
      {
        label: 'Sales & Movement',
        href: '/dashboard/admin/sales-movement',
        icon: '📊',
      },
      {
        label: 'Commission Testing',
        icon: '🧪',
        children: [
          {
            label: 'Product Matching Rewards',
            href: '/dashboard/admin/commission-testing/product-binary',
          },
          {
            label: 'Ranking Engine',
            href: '/dashboard/admin/commission-testing/ranking-engine',
          },
          {
            label: 'Reserve Ledger',
            href: '/dashboard/admin/commission-testing/reserve-ledger',
          },
          {
            label: 'Payout Ledger',
            href: '/dashboard/admin/commission-testing/payout-ledger',
          },
          {
            label: 'Flushout Report',
            href: '/dashboard/admin/commission-testing/flushout-report',
          },
        ],
      },
      { label: 'Reports', href: '/dashboard/admin/reports', icon: '📈' },
      {
        label: 'Report Testing',
        href: '/dashboard/admin/report-testing',
        icon: '🧪',
      },
      {
        label: 'Flushout/Overflow',
        href: '/dashboard/admin/flushout',
        icon: '⚡',
      },
    ],
  },
  {
    section: 'Security',
    items: [
      {
        label: 'Maintenance',
        href: '/dashboard/admin/maintenance',
        icon: '🛠️',
      },
      { label: 'Account Security', href: '/dashboard/admin/account-security', icon: '🔑' },
      { label: 'Admin Access', href: '/dashboard/admin/admin-access', icon: '🔐' },
      { label: 'Change Approvals', href: '/dashboard/admin/change-requests', icon: '✅' },
      { label: 'Audit Logs', href: '/dashboard/admin/audit-logs', icon: '🛡️' },
      {
        label: 'Support Center',
        href: '/dashboard/admin/support-center',
        icon: '🎧',
      },
      {
        label: 'Staff Access',
        href: '/dashboard/admin/support-staff',
        icon: '🧑‍💼',
      },
      {
        label: 'Area Managers',
        href: '/dashboard/admin/area-managers',
        icon: '🧭',
      },
    ],
  },
]

function Sidebar({
  networkMenu,
  user,
  pathname,
  upgrades,
  pendingPayouts,
  pendingMethods,
  pendingKyc,
  pendingOrderCount,
  onClose,
  onLogout,
}: {
  networkMenu: ReturnType<typeof useNetworkMenu>
  user: {
    id: string
    full_name: string
    username: string
    profile_photo?: string | null
    is_admin_delegate?: boolean
    admin_access_role?: string
    v3_preview?: boolean
    v3_settlement?: boolean
    is_staff?: boolean
    permissions?: string[]
  } | null
  pathname: string
  upgrades:number
  pendingPayouts: number
  pendingMethods: number
  pendingKyc: number
  pendingOrderCount: number
  onClose: () => void
  onLogout: () => void
}) {
  const [expandedGroups, setExpandedGroups] = useState<Partial<Record<string, boolean>>>({})

  const isActive = (href: string) => {
    if (href === '/dashboard/admin' || href === '/dashboard/admin/resellers' || href === '/dashboard/admin/bonuses') {
      return pathname === href
    }
    return pathname === href || (href!=='/dashboard/admin/network' && pathname.startsWith(href + '/'))
  }

  const visibleNavItems = navItems
    .map((group) => ({
      ...group,
      items: group.items.filter(item=>item.href!=='/dashboard/admin/loyalty-wallet'||(user?.v3_settlement&&!user.v3_preview)).map(item=>user?.v3_preview && item.href==='/dashboard/admin/load'
        ? {...item,href:'/dashboard/admin/loyalty-wallet',label:'Load Management'} : item).filter((item) => {
        if (!user) return false
        if (item.href==='/dashboard/admin/member-kyc'||item.href==='/dashboard/admin/upgrades') return Boolean(user.v3_settlement && !user.is_staff && !user.is_admin_delegate)
        if (user.v3_preview && (item.children?.some(child => retiredPage(child.href)) || (item.href && retiredPage(item.href)))) return false
        if (item.href==='/dashboard/admin/load'||item.href==='/dashboard/admin/loyalty-wallet') return !user.is_staff && !user.is_admin_delegate
        if (!user.is_staff && !user.is_admin_delegate) return true
        if ('children' in item) return false
        if (user.is_admin_delegate) return canDelegateAccess(item.href, 'GET')
        const required = adminStaffPermissionForPath(item.href)
        return (
          required !== '__owner_only__' &&
          required !== null &&
          Boolean(user.permissions?.includes(required))
        )
      }),
    }))
    .filter((group) => group.items.length > 0)
    .map(group => {
      if (group.section !== 'Network') return group
      const liveOwner=user?.v3_settlement&&!user.is_staff&&!user.is_admin_delegate
      if (process.env.NODE_ENV !== 'development' && !liveOwner) return group
      return { section: 'Network', items: [...(process.env.NODE_ENV==='production'?group.items:[]),{
        label: 'Network Management', icon: '🔗',
        children: [
          { label: 'Sponsorship Network', href: '/dashboard/admin/network/connections' },
          ...(!user?.is_staff && !user?.is_admin_delegate ? [
            { label: 'Sponsorship Override', href: '/dashboard/admin/network/override' },
            { label: 'Nationwide Pool', href: '/dashboard/admin/network/pool' },
          ] : []),
        ],
      }] }
    })

  return (
    <div
      className="bg-[#010521] flex flex-col w-56"
      style={{ height: '100vh' }}
    >
      {/* ── Logo — never moves ── */}
      <div
        className="px-4 flex items-center gap-3 border-b border-white/5 flex-shrink-0"
        style={{ height: '56px' }}
      >
        <div className="w-8 h-8 relative flex-shrink-0">
          <Image
            src="/hiroma-logo.jpg"
            alt="Hiroma"
            fill
            className="object-contain rounded-md"
          />
        </div>
        <span className="text-white font-medium text-sm tracking-[0.2em]">
          HIROMA
        </span>
      </div>

      {/* ── Nav — scrolls if needed, hidden scrollbar ── */}
      <nav
        className="scrollbar-hide flex-1 py-3 px-3"
        style={{
          overflowY: 'auto',
          scrollbarWidth: 'none',
          msOverflowStyle: 'none',
        }}
      >
        {visibleNavItems.map((group) => (
          <div key={group.section} className="mb-3">
            {!(process.env.NODE_ENV === "development" && group.section === "Network") && <p className="text-white/30 text-xs font-medium tracking-widest uppercase px-2 py-1">
              {group.section}
            </p>}
            {group.items.map((item) => {
              if ('children' in item) {
                const active = item.children.some((child) => isActive(child.href))
                const isNetwork = item.label === 'Network Management'
                const expanded = isNetwork ? networkMenu.open : (expandedGroups[item.label] ?? active)

                return (
                  <div key={item.label} className="mb-0.5">
                    <button
                      type="button"
                      onClick={isNetwork ? networkMenu.toggle : () => setExpandedGroups((groups) => ({ ...groups, [item.label]: !expanded }))}
                      aria-expanded={expanded}
                      className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm transition-all duration-150 ${
                        active
                          ? 'bg-[#C9A84C]/15 text-[#C9A84C]'
                          : 'text-white/50 hover:bg-white/5 hover:text-white'
                      }`}
                    >
                      <span className="text-base">{item.icon}</span>
                      <span className={item.label==="Network Management"?"flex-1 text-xs":"flex-1"}>{item.label}</span>
                      <span
                        className={`text-xs transition-transform ${expanded ? 'rotate-180' : ''}`}
                      >
                        ⌄
                      </span>
                    </button>
                    {expanded && (
                      <div className="ml-5 mt-1 border-l border-white/20 pl-2">
                        {item.children.map((child) => (
                          <Link
                            key={child.href}
                            href={child.href}
                            onClick={onClose}
                            aria-current={isActive(child.href) ? "page" : undefined}
                            className={`mb-0.5 flex rounded-md px-3 py-1.5 text-xs transition-colors ${
                              isActive(child.href)
                                ? 'bg-[#C9A84C]/15 text-[#C9A84C]'
                                : 'text-white/50 hover:bg-white/5 hover:text-white'
                            }`}
                          >
                            {child.label}
                          </Link>
                        ))}
                      </div>
                    )}
                  </div>
                )
              }

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={onClose}
                  className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm mb-0.5 transition-all duration-150 ${
                    isActive(item.href)
                      ? 'bg-[#C9A84C]/15 text-[#C9A84C] border-l-2 border-[#C9A84C] rounded-l-none pl-2.5'
                      : 'text-white/50 hover:text-white hover:bg-white/5'
                  }`}
                >
                  <span className="text-base">{item.icon}</span>
                  <span className="flex-1">{item.label}</span>
                  {item.href==='/dashboard/admin/upgrades'&&upgrades>0&&<span aria-label={upgrades+' open upgrade requests'} className="inline-flex min-w-5 justify-center rounded-full bg-rose-600 px-1.5 py-0.5 text-xs font-bold text-white">{upgrades}</span>}
                  {item.href === '/dashboard/admin/payment-methods' && pendingMethods>0 && (
                    <span aria-live="polite" aria-label={pendingMethods+' pending payout accounts'} className="rounded-full bg-rose-600 px-2 py-0.5 text-xs font-bold text-white">{pendingMethods}</span>
                  )}
                  {item.href === '/dashboard/admin/payouts' && pendingPayouts>0 && (
                    <span aria-live="polite" aria-label={pendingPayouts+' pending payout requests'} className="inline-flex min-w-5 items-center justify-center rounded-full bg-rose-600 px-1.5 py-0.5 text-xs font-bold text-white">{pendingPayouts}</span>
                  )}
                  {item.href === '/dashboard/admin/member-kyc' && pendingKyc>0 && (
                    <span aria-live="polite" aria-label={pendingKyc+' pending KYC requests'} className="inline-flex min-w-5 items-center justify-center rounded-full bg-rose-600 px-1.5 py-0.5 text-xs font-bold text-white">{pendingKyc}</span>
                  )}
                  {item.href === '/dashboard/admin/orders' &&
                    pendingOrderCount > 0 && (
                      <span
                        aria-label={`${pendingOrderCount} pending orders`}
                        className="inline-flex min-w-5 items-center justify-center rounded-full bg-[#e05252] px-1.5 py-0.5 text-[10px] font-bold leading-none text-white shadow-sm"
                      >
                        {pendingOrderCount > 99 ? '99+' : pendingOrderCount}
                      </span>
                    )}
                </Link>
              )
            })}
          </div>
        ))}
      </nav>

      {/* ── User Footer — always visible at bottom ── */}
      <div className="px-3 py-3 border-t border-white/5 bg-[#010521] flex-shrink-0">
        <div className="flex items-center gap-2.5 mb-2">
          <div className="w-7 h-7 rounded-full bg-[#C9A84C]/20 border border-[#C9A84C]/40 flex items-center justify-center flex-shrink-0 overflow-hidden">
            {user?.profile_photo ? (
              <img
                src={user.profile_photo}
                alt=""
                className="h-full w-full object-cover"
              />
            ) : (
              <span className="text-[#C9A84C] text-xs font-bold">
                {user?.full_name?.charAt(0) || 'A'}
              </span>
            )}
          </div>
          <div className="overflow-hidden">
            <p className="text-white text-xs font-medium truncate">
              {user?.full_name || 'Admin'}
            </p>
            <p className="text-white/40 text-xs truncate">
              @{user?.username || 'hiroadmin'}
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}

export default function AdminLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const pathname = usePathname()
  const router = useRouter()
  const [showWarning, setShowWarning] = useState(false)
  const [countdown, setCountdown] = useState(30)

  const { stayLoggedIn } = useAutoLogout({
    onWarning: (secs) => {
      setShowWarning(true)
      setCountdown(secs)
    },
    onActive: () => {
      setShowWarning(false)
      setCountdown(30)
    },
    onLogout: () => {
      setShowWarning(false)
    },
  })
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [profileMenuOpen, setProfileMenuOpen] = useState(false)
  const [user, setUser] = useState<{
    id: string
    full_name: string
    username: string
    profile_photo?: string | null
    is_admin_delegate?: boolean
    admin_access_role?: string
    v3_preview?: boolean
    v3_settlement?: boolean
    is_staff?: boolean
    permissions?: string[]
  } | null>(null)
  const [pendingOrderCount, setPendingOrderCount] = useState(0)

  useEffect(() => {
    fetch('/api/auth/me')
      .then((res) => res.json())
      .then((data) => {
        if (data.user) setUser(data.user)
      })
      .catch(() => router.push('/login'))
  }, [router])

  useEffect(() => {
    if (!user?.is_staff && !user?.is_admin_delegate) return
    if (user.is_admin_delegate && canDelegateAccess(pathname, 'GET')) return
    const required = adminStaffPermissionForPath(pathname)
    if (
      required === '__owner_only__' ||
      (required && !user.permissions?.includes(required))
    ) {
      router.replace(firstAdminStaffRoute(user.permissions || []))
    }
  }, [pathname, router, user])

  useEffect(() => {
    if (!user) return
    if (user.is_staff && !user.permissions?.includes('orders')) return

    const loadPendingOrders = async () => {
      try {
        const response = await fetch('/api/admin/orders/pending-count', {
          credentials: 'include',
          cache: 'no-store',
        })
        if (!response.ok) return
        const data = await response.json()
        setPendingOrderCount(Number(data.pending || 0))
      } catch {}
    }

    void loadPendingOrders()
    const timer = window.setInterval(loadPendingOrders, 15_000)
    window.addEventListener('focus', loadPendingOrders)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', loadPendingOrders)
    }
  }, [pathname, user])

  useEffect(() => {
    const updatePhoto = (event: Event) =>
      setUser((current) =>
        current
          ? {
              ...current,
              profile_photo: (event as CustomEvent<string | null>).detail,
            }
          : current,
      )
    window.addEventListener('hiroma-profile-photo-change', updatePhoto)
    return () =>
      window.removeEventListener('hiroma-profile-photo-change', updatePhoto)
  }, [])

  const upgrades=useStarterCount(!!user?.v3_settlement&&!user.is_staff&&!user.is_admin_delegate)
  const payouts=usePendingPayouts(user&&!user.is_staff&&!user.is_admin_delegate?user.id:undefined)
  const networkMenu = useNetworkMenu(user?.id)
  const [pendingMethods,setPendingMethods]=useState(0)
  useEffect(()=>{
    if(!user?.id || user.is_staff || user.is_admin_delegate)return
    let current:AbortController
    const refresh=async()=>{
      current?.abort()
      const controller=current=new AbortController()
      try{
        const res=await fetch('/api/payment-methods?review=counts',{cache:'no-store',signal:controller.signal})
        if(!res.ok)return
        const {counts}=await res.json()
        if(!controller.signal.aborted)setPendingMethods(counts.loyalty+counts.approvals+counts.resellers)
      }catch{/* Keep the last successful count. */}
    }
    void refresh()
    const timer=setInterval(refresh,30000)
    window.addEventListener('payment-reviewed',refresh)
    return ()=>{current?.abort();clearInterval(timer);window.removeEventListener('payment-reviewed',refresh)}
  },[user?.id,user?.is_staff,user?.is_admin_delegate])
  const [pendingKyc,setPendingKyc]=useState(0)
  useEffect(()=>{
    setPendingKyc(0)
    if(!user?.v3_settlement || user.is_staff || user.is_admin_delegate)return
    let lastVersion:string|undefined
    let controller:AbortController|undefined
    async function refresh(){
      if(document.hidden)return
      controller?.abort()
      const current=controller=new AbortController()
      try{
        const res=await fetch('/api/admin/member-kyc',{method:'POST',cache:'no-store',signal:current.signal,
          headers:{'Content-Type':'application/json'},body:JSON.stringify({step:'count'})})
        if(res.status===403||res.status===401){if(!current.signal.aborted)setPendingKyc(0);return}
        if(!res.ok)return
        const {pending,latest}=await res.json()
        if(!current.signal.aborted && Number.isInteger(pending)){
          setPendingKyc(pending)
          const version=pending+'-'+latest
          if(lastVersion!==undefined && version!==lastVersion)window.dispatchEvent(new Event('kyc-changed'))
          lastVersion=version
        }
      }catch{/* Keep the last known count during reconnects. */}
    }
    void refresh()
    const timer=setInterval(refresh,30000)
    document.addEventListener('visibilitychange',refresh)
    window.addEventListener('kyc-reviewed',refresh)
    return ()=>{
      controller?.abort()
      clearInterval(timer)
      document.removeEventListener('visibilitychange',refresh)
      window.removeEventListener('kyc-reviewed',refresh)
    }
  },[user?.id,user?.v3_settlement,user?.is_staff,user?.is_admin_delegate])

  const handleLogout = async () => {
    await fetch('/api/auth/logout', { method: 'POST' })
    router.push('/login')
  }

  const currentLabel = pathname === '/dashboard/admin/network/override' ? 'Sponsorship Override' :
    pathname === '/dashboard/admin/network/pool' ? 'Nationwide Pool' :
    pathname === '/dashboard/admin/loyalty-wallet' ? 'Load Management' : pathname === '/dashboard/admin/network/connections' ? 'Sponsorship Network' :
    navItems
      .flatMap((g) => g.items)
      .find((i) =>
        i.href === '/dashboard/admin'
          ? pathname === i.href
          : pathname.startsWith(i.href),
      )?.label || 'Dashboard'

  return (
    <div
      style={{
        display: 'flex',
        height: '100vh',
        overflow: 'hidden',
        background: '#F0F2F8',
      }}
    >
      {/* Inactivity warning */}
      {showWarning && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[100] bg-[#9a6f1e] text-white text-sm px-6 py-3 rounded-xl shadow-xl flex items-center gap-3 whitespace-nowrap">
          <span>
            ⚠️ You will be logged out in <strong>{countdown}s</strong> due to
            inactivity. Move your mouse or press any key to stay logged in.
          </span>
          <button
            onClick={() => setShowWarning(false)}
            className="bg-white/20 hover:bg-white/30 px-3 py-1 rounded-lg text-xs font-medium transition-colors flex-shrink-0"
          >
            Stay logged in
          </button>
        </div>
      )}
      {/* Desktop Sidebar */}
      <div className="hidden md:block flex-shrink-0">
        <Sidebar
          user={user}
          pathname={pathname}
          networkMenu={networkMenu} pendingMethods={pendingMethods} upgrades={upgrades} pendingPayouts={payouts?.count??0} pendingKyc={pendingKyc} pendingOrderCount={pendingOrderCount}
          onClose={() => {}}
          onLogout={handleLogout}
        />
      </div>

      {/* Mobile Sidebar */}
      {sidebarOpen && (
        <>
          <div
            className="fixed inset-0 bg-black/50 z-20 md:hidden"
            onClick={() => setSidebarOpen(false)}
          />
          <div className="fixed top-0 left-0 z-30 md:hidden">
            <Sidebar
              user={user}
              pathname={pathname}
              networkMenu={networkMenu} pendingMethods={pendingMethods} upgrades={upgrades} pendingPayouts={payouts?.count??0} pendingKyc={pendingKyc} pendingOrderCount={pendingOrderCount}
              onClose={() => setSidebarOpen(false)}
              onLogout={handleLogout}
            />
          </div>
        </>
      )}

      {/* Main */}
      <div
        style={{
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
          minWidth: 0,
          overflow: 'hidden',
        }}
      >
        {/* Topbar */}
        <header
          className="bg-[#010521] flex items-center justify-between px-4 border-b border-white/5 flex-shrink-0"
          style={{ height: '56px' }}
        >
          <div className="flex items-center gap-3">
            <button
              className="md:hidden text-white/60 hover:text-white"
              onClick={() => setSidebarOpen(!sidebarOpen)}
            >
              <svg
                className="w-5 h-5"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M4 6h16M4 12h16M4 18h16"
                />
              </svg>
            </button>
            <span className="text-white/60 text-sm">{currentLabel}</span>
          </div>

          <div className="flex items-center gap-3">
            <NotificationBell pendingKyc={pendingKyc} userId={user?.id} role="admin" />
            <span className="bg-[#C9A84C]/20 text-[#C9A84C] text-xs font-semibold px-3 py-1 rounded-full border border-[#C9A84C]/30 tracking-wide">
              ADMIN
            </span>
            <div className="relative">
              <button
                onClick={() => setProfileMenuOpen(!profileMenuOpen)}
                className="w-8 h-8 rounded-full bg-[#1A2F5E] border-2 border-[#C9A84C]/50 flex items-center justify-center overflow-hidden hover:border-[#C9A84C] transition-colors"
              >
                {user?.profile_photo ? (
                  <img
                    src={user.profile_photo}
                    alt=""
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <span className="text-[#C9A84C] text-xs font-bold">
                    {user?.full_name?.charAt(0) || 'A'}
                  </span>
                )}
              </button>
              {profileMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-40"
                    onClick={() => setProfileMenuOpen(false)}
                  />
                  <div className="absolute right-0 top-10 z-50 bg-white rounded-2xl shadow-xl border border-[#0D1B3E]/8 w-52 overflow-hidden">
                    {/* User info */}
                    <div className="px-4 py-3 border-b border-[#0D1B3E]/8 bg-[#f8f9fc]">
                      <p className="text-xs font-bold text-[#0D1B3E]">
                        {user?.full_name || 'Admin'}
                      </p>
                      <p className="text-[10px] text-gray-400">
                        @{user?.username || 'hiroadmin'}
                      </p>
                    </div>
                    {/* Menu items */}
                    <div className="py-1">
                      <Link
                        href="/dashboard/admin/tiers"
                        onClick={() => setProfileMenuOpen(false)}
                        className="flex items-center gap-3 px-4 py-2.5 hover:bg-[#f8f9fc] transition-colors"
                      >
                        <span className="text-base">⚙️</span>
                        <span className="text-xs text-[#0D1B3E] font-medium">
                          Tier Settings
                        </span>
                      </Link>
                      <Link
                        href="/dashboard/admin/settings"
                        onClick={() => setProfileMenuOpen(false)}
                        className="flex items-center gap-3 px-4 py-2.5 hover:bg-[#f8f9fc] transition-colors"
                      >
                        <span className="text-base">🔧</span>
                        <span className="text-xs text-[#0D1B3E] font-medium">
                          Settings
                        </span>
                      </Link>
                    </div>
                    <div className="border-t border-[#0D1B3E]/8 py-1">
                      <button
                        onClick={() => {
                          setProfileMenuOpen(false)
                          handleLogout()
                        }}
                        className="flex items-center gap-3 px-4 py-2.5 hover:bg-[#fdecea] transition-colors w-full text-left"
                      >
                        <span className="text-base">🚪</span>
                        <span className="text-xs text-[#e05252] font-medium">
                          Sign Out
                        </span>
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </header>

        {/* Page Content */}
        <main style={{ flex: 1, overflowY: 'auto', padding: '20px' }}>
          {user?.is_admin_delegate && <div role="status" className="mb-4 rounded-xl border border-[#C9A84C]/30 bg-[#C9A84C]/10 px-4 py-3 text-xs text-[#0D1B3E]"><strong className="capitalize">{user.admin_access_role} access</strong> · Direct system changes are blocked. {user.admin_access_role === 'viewer' ? 'You can view records and approval history.' : 'Use Change Approvals for Product and System Settings requests.'} <Link href="/dashboard/admin/change-requests" className="font-semibold underline">Open Change Approvals</Link></div>}
          <PayoutContext.Provider value={payouts}>{children}</PayoutContext.Provider>
        </main>
      </div>
    </div>
  )
}
