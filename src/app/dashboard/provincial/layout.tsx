'use client'

import { useState, useEffect } from 'react'
import NotificationBell from '@/app/components/ui/NotificationBell'
import Link from 'next/link'
import Image from 'next/image'
import { usePathname, useRouter } from 'next/navigation'
import { useAutoLogout } from '@/app/hooks/useAutoLogout'

// ============================================================
// NAV ITEMS
// ============================================================

const navItems = [
  {
    section: 'Main',
    items: [
      { label: 'Dashboard', href: '/dashboard/provincial', icon: '📊' },
    ],
  },
  {
    section: 'Distribution',
    items: [
      { label: 'Inventory',        href: '/dashboard/provincial/inventory',      icon: '📦' },
      { label: 'Orders',           href: '/dashboard/provincial/orders',         icon: '🛒' },
      { label: 'Payment Methods',  href: '/dashboard/provincial/payment-methods', icon: '💳' },
    ],
  },
  {
    section: 'Network',
    items: [
      { label: 'Distributors', href: '/dashboard/provincial/distributors', icon: '🏢' },
      { label: 'Resellers',    href: '/dashboard/provincial/resellers',    icon: '👥' },
    ],
  },
  {
    section: 'Account',
    items: [
      { label: 'Digital ID', href: '/dashboard/provincial/digital-id', icon: 'ID' },
    ],
  },
]

// ============================================================
// SIDEBAR
// ============================================================

function Sidebar({
  user,
  pathname,
  onClose,
  onLogout,
}: {
  user: { is_staff?: boolean; id: string; full_name: string; username: string; profile_photo?: string | null; distributor_profile?: { coverage_area: string } } | null
  pathname: string
  onClose: () => void
  onLogout: () => void
}) {
  const isActive = (href: string) => {
    if (href === '/dashboard/provincial') return pathname === href
    return pathname.startsWith(href)
  }

  return (
    <div className="w-56 bg-[#010521] flex flex-col" style={{ height: '100vh' }}>
      {/* Logo */}
      <div className="px-4 flex items-center gap-3 border-b border-white/5 flex-shrink-0" style={{ height: '56px' }}>
        <div className="w-8 h-8 relative flex-shrink-0">
          <Image src="/hiroma-logo.jpg" alt="Hiroma" fill className="object-contain rounded-md" />
        </div>
        <span className="text-white font-medium text-sm tracking-[0.2em]">HIROMA</span>
      </div>

      {/* Nav */}
      <nav
        className="scrollbar-hide flex-1 py-3 px-3"
        style={{ overflowY: 'auto', scrollbarWidth: 'none', msOverflowStyle: 'none' }}
      >
        {navItems.map((group) => (
          <div key={group.section} className="mb-3">
            <p className="text-white/30 text-xs font-medium tracking-widest uppercase px-2 py-1">
              {group.section}
            </p>
            {group.items.map((item) => (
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
              </Link>
            ))}
          </div>
        ))}
      </nav>

      {/* Footer */}
      <div className="px-3 py-3 border-t border-white/5 flex-shrink-0 bg-[#010521]">
        <div className="flex items-center gap-2.5 mb-2">
          <div className="w-7 h-7 rounded-full bg-[#C9A84C]/20 border border-[#C9A84C]/40 flex items-center justify-center flex-shrink-0 overflow-hidden">
            {user?.profile_photo ? <img src={user.profile_photo} alt="" className="h-full w-full object-cover" /> : <span className="text-[#C9A84C] text-xs font-bold">{user?.full_name?.charAt(0) || 'P'}</span>}
          </div>
          <div className="overflow-hidden">
            <p className="text-white text-xs font-medium truncate">{user?.full_name || 'Provincial Dist.'}</p>
            <p className="text-white/40 text-xs truncate">
              {user?.distributor_profile?.coverage_area || 'Provincial distributor'}
            </p>
          </div>
        </div>

      </div>
    </div>
  )
}

// ============================================================
// LAYOUT
// ============================================================

export default function CityLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const router = useRouter()
  const [showWarning, setShowWarning] = useState(false)
  const [countdown, setCountdown]     = useState(30)

  const [sidebarOpen, setSidebarOpen]     = useState(false)
  const [profileMenuOpen, setProfileMenuOpen] = useState(false)
  const [user, setUser] = useState<Parameters<typeof Sidebar>[0]['user']>(null)
  const { stayLoggedIn } = useAutoLogout({
    disabled: !!user && !user.is_staff,
    onWarning: (secs) => { setShowWarning(true); setCountdown(secs) },
    onActive:  ()     => { setShowWarning(false); setCountdown(30) },
    onLogout:  ()     => { setShowWarning(false) },
  })

  useEffect(() => {
    fetch('/api/auth/me')
      .then((r) => r.json())
      .then((data) => {
        if (data.user) setUser(data.user)
        else router.push('/login')
      })
      .catch(() => router.push('/login'))
  }, [router])

  useEffect(() => {
    const updatePhoto = (event: Event) => setUser((current) => current ? { ...current, profile_photo: (event as CustomEvent<string | null>).detail } : current)
    window.addEventListener('hiroma-profile-photo-change', updatePhoto)
    return () => window.removeEventListener('hiroma-profile-photo-change', updatePhoto)
  }, [])

  const handleLogout = async () => {
    await fetch('/api/auth/logout', { method: 'POST' })
    router.push('/login')
  }

  const currentLabel =
    navItems
      .flatMap((g) => g.items)
      .find((i) =>
        i.href === '/dashboard/provincial' ? pathname === i.href : pathname.startsWith(i.href)
      )?.label || 'Dashboard'

  return (
    <div style={{ display: 'flex', height: '100vh', overflow: 'hidden', background: '#F0F2F8' }}>
      {/* Inactivity warning */}
      {showWarning && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[100] bg-[#9a6f1e] text-white text-sm px-6 py-3 rounded-xl shadow-xl flex items-center gap-3 whitespace-nowrap">
          <span>⚠️ You will be logged out in <strong>{countdown}s</strong> due to inactivity. Move your mouse or press any key to stay logged in.</span>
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
        <Sidebar user={user} pathname={pathname} onClose={() => {}} onLogout={handleLogout} />
      </div>

      {/* Mobile Sidebar */}
      {sidebarOpen && (
        <>
          <div className="fixed inset-0 bg-black/50 z-20 md:hidden" onClick={() => setSidebarOpen(false)} />
          <div className="fixed top-0 left-0 z-30 md:hidden">
            <Sidebar user={user} pathname={pathname} onClose={() => setSidebarOpen(false)} onLogout={handleLogout} />
          </div>
        </>
      )}

      {/* Main */}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, overflow: 'hidden' }}>

        {/* Topbar */}
        <header className="bg-[#010521] flex items-center justify-between px-4 border-b border-white/5 flex-shrink-0" style={{ height: '56px' }}>
          <div className="flex items-center gap-3">
            <button className="md:hidden text-white/60 hover:text-white" onClick={() => setSidebarOpen(!sidebarOpen)}>
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
              </svg>
            </button>
            <span className="text-white/60 text-sm">{currentLabel}</span>
          </div>
          <div className="flex items-center gap-3">
            <NotificationBell userId={user?.id} role="provincial" />
            <span className="bg-[#1D9E75]/20 text-[#1D9E75] text-xs font-semibold px-3 py-1 rounded-full border border-[#1D9E75]/30 tracking-wide">
              PROVINCIAL DIST.
            </span>
            <div className="relative">
              <button onClick={() => setProfileMenuOpen(!profileMenuOpen)}
                className="w-8 h-8 rounded-full bg-[#1A2F5E] border-2 border-[#C9A84C]/50 flex items-center justify-center overflow-hidden hover:border-[#C9A84C] transition-colors">
                {user?.profile_photo ? <img src={user.profile_photo} alt="" className="h-full w-full object-cover" /> : <span className="text-[#C9A84C] text-xs font-bold">{user?.full_name?.charAt(0) || 'P'}</span>}
              </button>
              {profileMenuOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setProfileMenuOpen(false)} />
                  <div className="absolute right-0 top-10 z-50 bg-white rounded-2xl shadow-xl border border-[#0D1B3E]/8 w-52 overflow-hidden">
                    <div className="px-4 py-3 border-b border-[#0D1B3E]/8 bg-[#f8f9fc]">
                      <p className="text-xs font-bold text-[#0D1B3E]">{user?.full_name || 'Provincial Dist.'}</p>
                      <p className="text-[10px] text-gray-400">@{user?.username || ''}</p>
                    </div>
                    <div className="py-1">
                      <Link href="/dashboard/provincial/profile" onClick={() => setProfileMenuOpen(false)}
                        className="flex items-center gap-3 px-4 py-2.5 hover:bg-[#f8f9fc] transition-colors">
                        <span className="text-base">👤</span>
                        <span className="text-xs text-[#0D1B3E] font-medium">Profile</span>
                      </Link>
                      <Link href="/dashboard/provincial/digital-id" onClick={() => setProfileMenuOpen(false)}
                        className="flex items-center gap-3 px-4 py-2.5 hover:bg-[#f8f9fc] transition-colors">
                        <span className="grid h-4 w-4 place-items-center rounded bg-[#7c5dba] text-[9px] font-bold text-white">ID</span>
                        <span className="text-xs text-[#0D1B3E] font-medium">Digital ID</span>
                      </Link>
                      <Link href="/dashboard/provincial/settings" onClick={() => setProfileMenuOpen(false)}
                        className="flex items-center gap-3 px-4 py-2.5 hover:bg-[#f8f9fc] transition-colors">
                        <span className="text-base" aria-hidden="true">&#9881;</span>
                        <span className="text-xs text-[#0D1B3E] font-medium">Settings</span>
                      </Link>
                    </div>
                    <div className="border-t border-[#0D1B3E]/8 py-1">
                      <button onClick={() => { setProfileMenuOpen(false); handleLogout() }}
                        className="flex items-center gap-3 px-4 py-2.5 hover:bg-[#fdecea] transition-colors w-full text-left">
                        <span className="text-base">🚪</span>
                        <span className="text-xs text-[#e05252] font-medium">Sign Out</span>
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
          {children}
        </main>
      </div>
    </div>
  )
}
