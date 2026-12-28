'use client'

import { useState, useEffect, useRef, useSyncExternalStore } from 'react'
import { MembershipContext } from './MembershipContext'
import Activation,{type Progress} from './Activation'
import InviteBanner from './InviteBanner'
import MemberHome from './MemberHome'
import {MemberBell,useMemberAlerts} from './MemberAlerts'
import {approvedToolPage,memberDestination} from '@/app/lib/approvedTools'
import {accountMenu,memberSection,loyaltyMenu as walletMenu} from './navigation'

function watchHash(fn:()=>void){
  window.addEventListener('hashchange',fn)
  return ()=>window.removeEventListener('hashchange',fn)
}
import Link from 'next/link'
import Image from 'next/image'
import { usePathname, useRouter } from 'next/navigation'
import { useAutoLogout } from '@/app/hooks/useAutoLogout'
import NotificationBell from '@/app/components/ui/NotificationBell'
import FirstLoginPasswordModal from '@/app/components/security/FirstLoginPasswordModal'
import HiroFloatingChat from '@/app/components/hiro/HiroFloatingChat'
import styles from './reseller-theme.module.css'
import { Orientation } from './Guide'

type ThemeName = 'default' | 'modern' | 'testing'

const navItems = [...accountMenu(false),{section:'More tools',items:[
  {label:'Rank Advancement',href:'/dashboard/reseller/rank-advancement',icon:'♙'},
  {label:'Payouts',href:'/dashboard/reseller/payouts',icon:'💸'},
  {label:'Payment Method',href:'/dashboard/reseller/payment-methods',icon:'💳'},
  {label:'Daily Inspiration',href:'/dashboard/reseller/daily-inspiration',icon:'🌞'},
  {label:'Ask Hiro',href:'/dashboard/reseller/hiro',icon:'✨'},
  {label:'Marketing Center',href:'/dashboard/reseller/marketing-center',icon:'📣'},
  {label:'Learning Center',href:'/dashboard/reseller/learning-center',icon:'🎓'},
]}]

const memberNav = [{section:'Membership',items:[
  {label:'My progress',href:'/dashboard/reseller',icon:'◈'},
  {label:'Shop & purchases',href:'/dashboard/reseller/orders',icon:'🛍️'},
  {label:'Digital ID',href:'/dashboard/reseller/digital-id',icon:'🪪'},
  {label:'Support',href:'/dashboard/reseller/support-center',icon:'💬'},
  {label:'Settings',href:'/dashboard/reseller/settings',icon:'⚙️'},
]}]

function Sidebar({
  approved,memberPage,preview,
  limited,
  user,
  pathname,
  onClose,
  onLogout,
  theme,
  themesEnabled,
  onThemeChange,
  onThemesToggle,
}: {
  approved?:boolean
  memberPage?:string
  preview?:boolean
  limited:boolean
  user: { full_name: string; username: string; referral_link?:string|null; profile_photo?: string | null; guide_enabled?: boolean } | null
  pathname: string
  onClose: () => void
  onLogout: () => void
  theme: ThemeName
  themesEnabled: boolean
  onThemeChange: (theme: ThemeName) => void
  onThemesToggle: () => void
}) {
  const [themeMenuOpen, setThemeMenuOpen] = useState(false)
  const NavLink=memberPage?'a':Link
  const itemsForAccount=approved?navItems.map(group=>({...group,items:group.items.map(item=>({
    ...item,href:memberDestination(item.href)
  }))})):memberPage?accountMenu(true,preview):limited?memberNav:navItems
  const isActive = (href: string) => {
    if(approved){
      if(pathname==='/dashboard/reseller')return href===(memberPage==='progress'?pathname:pathname+'#'+memberPage)
      return pathname===href.split('#')[0]||pathname.startsWith(href+'/')
    }
    if(memberPage)return href==='#'+memberPage
    if(href.endsWith('#place-order'))return pathname===href.split('#')[0]
    if (href === '/dashboard/reseller') return pathname === href
    return pathname.startsWith(href)
  }

  return (
    <div className={`${styles.sidebar} bg-[#010521] flex min-h-0 flex-col w-56`} style={{ height: '100dvh', maxHeight: '100dvh', overflow: 'hidden' }}>

      {/* Logo */}
      <div
        className={`${styles.sidebarBrand} px-4 flex items-center gap-3 border-b border-white/5 flex-shrink-0`}
        style={{ height: '56px' }}
      >
        <div className="w-8 h-8 relative flex-shrink-0">
          <Image src="/hiroma-logo.jpg" alt="Hiroma" fill className="object-contain rounded-md" />
        </div>
        <span className="text-white font-medium text-sm tracking-[0.2em]">HIROMA</span>
        <button type="button" onClick={onClose} aria-label="Close navigation" className="ml-auto grid h-11 w-11 place-items-center rounded-xl text-xl text-white/70 hover:bg-white/10 md:hidden">×</button>
      </div>

      {/* Nav */}
      <nav
        className={`${styles.sidebarNav} scrollbar-hide min-h-0 flex-1 touch-pan-y overflow-y-auto overscroll-contain py-3 px-3`}
        style={{ scrollbarWidth: 'none', msOverflowStyle: 'none', WebkitOverflowScrolling: 'touch' }}
      >
        {itemsForAccount.map((group) => (
          <div key={group.section} className="mb-3">
            <p className="text-white/30 text-xs font-medium tracking-widest uppercase px-2 py-1">
              {group.section}
            </p>
            {group.items.filter((item) => item.label !== 'Order History' &&
              (item.href !== '/dashboard/reseller/affiliate-link' || user?.referral_link) &&
              (item.href !== '/dashboard/reseller/how-it-works' || user?.guide_enabled)).map((item) => (
              <NavLink
                key={`${group.section}-${item.label}`}
                href={item.href}
                onClick={onClose}
                className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm mb-0.5 transition-all duration-150 ${'premiumOnly' in item && item.premiumOnly ? styles.premiumNavItem : ''} ${
                  isActive(item.href)
                    ? 'bg-[#C9A84C]/15 text-[#C9A84C] border-l-2 border-[#C9A84C] rounded-l-none pl-2.5'
                    : 'text-white/50 hover:text-white hover:bg-white/5'
                }`}
              >
                <span className="w-5 text-center text-sm flex-shrink-0" aria-hidden="true">
                  {item.icon}
                </span>
                <span className="flex-1">{item.label}</span>
              </NavLink>
            ))}
          </div>
        ))}
      </nav>

      {(!memberPage||approved)&&<div className="relative px-3 pb-2 flex-shrink-0">
        <button
          type="button"
          onClick={() => setThemeMenuOpen((open) => !open)}
          className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm text-white/55 transition-colors hover:bg-white/5 hover:text-white"
          aria-expanded={themeMenuOpen}
          aria-haspopup="menu"
        >
          <span className="w-5 text-center text-base" aria-hidden="true">✦</span>
          <span className="flex-1">Themes</span>
          <span className="text-[10px] font-semibold uppercase text-[#C9A84C]">
            {themesEnabled ? 'On' : 'Off'}
          </span>
        </button>

        {themeMenuOpen && (
          <>
            <button
              type="button"
              aria-label="Close themes menu"
              className="fixed inset-0 z-40 cursor-default"
              onClick={() => setThemeMenuOpen(false)}
            />
            <div
              role="menu"
              className="absolute bottom-full left-3 right-3 z-50 mb-2 overflow-hidden rounded-xl border border-white/10 bg-[#010521] p-1.5 shadow-2xl"
            >
              <button
                type="button"
                role="menuitemcheckbox"
                aria-checked={themesEnabled}
                onClick={onThemesToggle}
                className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left transition-colors hover:bg-white/5"
              >
                <span>
                  <span className="block text-xs font-semibold text-white">Themes</span>
                  <span className="block text-[10px] text-white/40">Turn on to choose a dashboard theme.</span>
                </span>
                <span className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${themesEnabled ? 'bg-emerald-500' : 'bg-white/20'}`}>
                  <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-[left] ${themesEnabled ? 'left-[18px]' : 'left-0.5'}`} />
                </span>
              </button>
              {themesEnabled && ([
                ['default', 'Default', 'Standard white dashboard display'],
                ['modern', 'Modern', 'Premium Hiroma navy display'],
                ['testing', 'Testing', 'Experimental blue-violet display'],
              ] as const).map(([value, label, description]) => (
                <button
                  key={value}
                  type="button"
                  role="menuitemradio"
                  aria-checked={theme === value}
                  onClick={() => {
                    onThemeChange(value)
                    setThemeMenuOpen(false)
                  }}
                  className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left transition-colors ${
                    theme === value ? 'bg-[#C9A84C]/15' : 'hover:bg-white/5'
                  }`}
                >
                  <span className={`flex h-4 w-4 items-center justify-center rounded-full border ${
                    theme === value
                      ? 'border-[#C9A84C] bg-[#C9A84C] text-[#0D1B3E]'
                      : 'border-white/30'
                  }`}>
                    {theme === value && <span className="text-[10px] font-bold">✓</span>}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-xs font-semibold text-white">{label}</span>
                    <span className="block text-[10px] text-white/40">{description}</span>
                  </span>
                </button>
              ))}
            </div>
          </>
        )}
      </div>}

      {/* User Footer */}
      <div className={`${styles.sidebarUser} px-3 py-3 border-t border-white/5 bg-[#010521] flex-shrink-0`}>
        <div className={`${styles.sidebarProfile} flex items-center gap-2.5 mb-2`}>
          <div className="w-7 h-7 overflow-hidden rounded-full bg-[#C9A84C]/20 border border-[#C9A84C]/40 flex items-center justify-center flex-shrink-0">
            {user?.profile_photo ? <img src={user.profile_photo} alt="" className="h-full w-full object-cover" /> : <span className="text-[#C9A84C] text-xs font-bold">{user?.full_name?.charAt(0) || 'R'}</span>}
          </div>
          <div className="overflow-hidden">
            <p className="text-white text-xs font-medium truncate">{user?.full_name || 'Reseller'}</p>
            <p className="text-white/40 text-xs truncate">@{user?.username || ''}</p>
          </div>
        </div>
        <div className={styles.sidebarStatusRow}>
          <span className={styles.sidebarOnline}>●&nbsp; Online</span>
          <button
            onClick={onLogout}
            aria-label="Sign out"
            className={`${styles.sidebarSignOut} text-white/40 text-xs hover:text-red-400 transition-colors duration-150 cursor-pointer`}
          >
            Sign out →
          </button>
        </div>
      </div>
    </div>
  )
}

export default function ResellerLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const router   = useRouter()
  const [showWarning, setShowWarning] = useState(false)
  const [countdown, setCountdown]     = useState(30)

  const [sidebarOpen, setSidebarOpen]     = useState(false)
  const drawerRef = useRef<HTMLDivElement>(null)
  const menuButtonRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!sidebarOpen) return
    const drawer = drawerRef.current
    const focusable = () => Array.from(drawer?.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), select, input, [tabindex="0"]') || []).filter(el => el.getClientRects().length > 0)
    focusable()[0]?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setSidebarOpen(false); return }
      if (event.key !== 'Tab') return
      const items = focusable(), first = items[0], last = items[items.length - 1]
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
    }
    const desktop = window.matchMedia('(min-width: 768px)')
    const closeOnDesktop = () => { if (desktop.matches) setSidebarOpen(false) }
    document.addEventListener('keydown', onKey)
    desktop.addEventListener('change', closeOnDesktop)
    return () => { document.removeEventListener('keydown', onKey); desktop.removeEventListener('change', closeOnDesktop); menuButtonRef.current?.focus() }
  }, [sidebarOpen])
  const [profileMenuOpen, setProfileMenuOpen] = useState(false)
  const [user, setUser] = useState<{
    is_staff?: boolean
    id: string
    full_name: string
    mobile?: string | null
    username: string
    referral_link?:string|null
    profile_photo?: string | null
    activation?:Progress|null
    guide_enabled?: boolean
    password_change_required?: boolean
    password_review_reason?: 'temporary_first_login' | 'temporary_day_3' | 'temporary_day_7' | 'temporary_day_30' | 'quarterly'
  } | null>(null)
  const { stayLoggedIn } = useAutoLogout({
    disabled: !!user && !user.is_staff,
    onWarning: (secs) => { setShowWarning(true); setCountdown(secs) },
    onActive:  ()     => { setShowWarning(false); setCountdown(30) },
    onLogout:  ()     => { setShowWarning(false) },
  })
  // Keep the server and first browser render identical. The saved browser
  // preference is applied only after hydration.
  const [theme, setTheme] = useState<ThemeName>('default')
  const [themesEnabled, setThemesEnabled] = useState(false)

  useEffect(() => {
    const stored = window.localStorage.getItem('hiroma-reseller-theme')
    const savedTheme = stored === 'testing' ? 'testing' : stored === 'modern' || stored === 'on' ? 'modern' : 'default'
    setTheme(savedTheme)
    setThemesEnabled(window.localStorage.getItem('hiroma-reseller-themes-enabled') === 'true' || savedTheme !== 'default')
    const syncSavedTheme = (event: Event) => {
      const nextTheme = (event as CustomEvent<ThemeName>).detail
      if (nextTheme === 'default' || nextTheme === 'modern' || nextTheme === 'testing') setTheme(nextTheme)
    }
    window.addEventListener('hiroma-reseller-theme-change', syncSavedTheme)
    return () => {
      window.removeEventListener('hiroma-reseller-theme-change', syncSavedTheme)
    }
  }, [])

  const handleThemeChange = (nextTheme: ThemeName) => {
    setTheme(nextTheme)
    setThemesEnabled(nextTheme !== 'default')
    window.localStorage.setItem('hiroma-reseller-theme', nextTheme)
    window.localStorage.setItem('hiroma-reseller-themes-enabled', String(nextTheme !== 'default'))
  }

  const handleThemesToggle = () => {
    const nextEnabled = !themesEnabled
    setThemesEnabled(nextEnabled)
    window.localStorage.setItem('hiroma-reseller-themes-enabled', String(nextEnabled))
    if (!nextEnabled) handleThemeChange('default')
  }

  const membership=user?.activation?.v3
  const hash=useSyncExternalStore(watchHash,()=>location.hash.slice(1),()=> 'progress')
  const approved=membership?.tier==='reseller'&&!membership.preview
  const tool=approved&&approvedToolPage(pathname)
  const section=membership?memberSection(hash,!!membership.preview,membership.tier==null):undefined
  const alerts=useMemberAlerts(!!membership&&!membership.preview,section?.id==='notifications')
  const themedDashboard = (!membership||approved)&&theme !== 'default'

  const [loadError,setLoadError]=useState(false)
  const pending=!!user?.activation && !user.activation.activated_at
  const limited=!user || (pending&&!approved)
  const showProgress=!approved&&pending && !['orders','profile','settings','digital-id','support-center','notifications'].includes(pathname.split('/')[3])
  useEffect(() => {
    let cancelled=false
    const load=()=>fetch('/api/auth/me', { cache: 'no-store' })
       .then((res) => {
        if (!res.ok) throw new Error()
        return res.json()
      })
      .then((data) => { if (!data.user) throw new Error(); if (!cancelled) { setLoadError(false); setUser(data.user) } })
      .catch(() => { if (!cancelled) setLoadError(true) })
    void load()
    window.addEventListener('focus',load)
    const timer=setInterval(()=>{if(!document.hidden && pending)void load()},30000)

    const syncProfilePhoto = (event: Event) => {
      const profilePhoto = (event as CustomEvent<string | null>).detail
      setUser((current) => current ? { ...current, profile_photo: profilePhoto } : current)
    }
    window.addEventListener('hiroma-reseller-profile-photo-change', syncProfilePhoto)
    return () => {cancelled=true;clearInterval(timer);window.removeEventListener('focus',load);window.removeEventListener('hiroma-reseller-profile-photo-change', syncProfilePhoto)}
  }, [router,pathname,pending])

  const handleLogout = async () => {
    await fetch('/api/auth/logout', { method: 'POST' })
    router.push('/login')
  }

  const currentLabel = (!tool&&section?.label) ||
    navItems
      .flatMap((g) => g.items)
      .find((i) =>
        i.href === '/dashboard/reseller'
          ? pathname === i.href
          : pathname===i.href.split('#')[0]||pathname.startsWith(i.href+'/')
      )?.label || (pathname === '/dashboard/reseller/notifications' ? 'Notifications' : 'Dashboard')

  const loyalty=membership && membership.tier==null
  const [loyaltyMenu,setLoyaltyMenu]=useState(false)
  const memberContent=!tool&&user?.activation?.v3&&section
    ? <MemberHome key={user.id} section={section} alerts={alerts} name={user.full_name} mobile={user.mobile??''} username={user.username} progress={user.activation} logout={handleLogout}/>
    : null

  return (
    <div
      className={`${styles.shell} ${themedDashboard ? styles.dark : ''} ${(!membership||approved)&&theme === 'testing' ? styles.testing : ''}`}
      data-reseller-theme={theme}
      style={{
        display: 'flex',
        height: '100dvh',
        overflow: 'hidden',
        background: themedDashboard ? '#050D20' : '#F0F2F8',
      }}
    >
      <FirstLoginPasswordModal
        open={Boolean(user?.password_change_required)}
        reviewReason={user?.password_review_reason}
        onResolved={() => setUser((current) => current
          ? { ...current, password_change_required: false }
          : current)}
      />
      {user?.guide_enabled && !user.password_change_required && <Orientation key={user.id} />}
      {!limited && !sidebarOpen && <HiroFloatingChat />}

      {/* Inactivity warning */}
      {showWarning && (
        <div className="fixed top-4 left-1/2 z-[100] flex w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 flex-wrap items-center gap-3 rounded-xl bg-[#9a6f1e] px-4 py-3 text-sm text-white shadow-xl">
          <span>⚠️ You will be logged out in <strong>{countdown}s</strong> due to inactivity. Move your mouse or press any key to stay logged in.</span>
          <button
            onClick={() => setShowWarning(false)}
            className="bg-white/20 hover:bg-white/30 px-3 py-1 rounded-lg text-xs font-medium transition-colors flex-shrink-0"
          >
            Stay logged in
          </button>
        </div>
      )}

      {loyalty&&section?<div className="h-full w-full overflow-y-auto bg-[#f0f2f8] text-[#0d2046]">
        <header className="flex items-center justify-between bg-[#010521] px-2 py-3 text-xs text-white sm:px-5 sm:text-sm">
          <button onClick={()=>setLoyaltyMenu(!loyaltyMenu)} aria-expanded={loyaltyMenu} className="md:hidden">☰ Menu</button>
          <strong className="tracking-widest md:mr-auto">HIROMA</strong>
          {!membership.preview&&<MemberBell alerts={alerts} close={()=>setLoyaltyMenu(false)}/>}
          <a className="text-amber-200 md:hidden" href="#id" onClick={()=>setLoyaltyMenu(false)}>Digital ID</a>
          <button className="md:ml-4" onClick={handleLogout}>Sign out</button>
        </header>
        <div className="md:flex">
          <nav className={(loyaltyMenu?'block':'hidden')+' bg-[#010521] px-3 pb-8 text-sm text-slate-300 md:block md:min-h-[95vh] md:w-56 md:shrink-0'}>
            {walletMenu(!!membership.preview).map(group=><div key={group.section}>
              <h2 className="px-3 pb-1 pt-5 text-xs font-semibold uppercase tracking-widest text-slate-400">{group.section}</h2>
              {group.items.map(({href,icon,label})=><a key={href} href={href} onClick={()=>setLoyaltyMenu(false)} aria-current={href==='#'+section.id?'page':undefined}
                className="flex items-center gap-3 rounded-lg px-3 py-2.5 hover:bg-white/10 aria-[current=page]:bg-white/10 aria-[current=page]:text-amber-200">
                <span aria-hidden="true" className="w-5 shrink-0 text-center">{icon}</span>{href==='#progress'?'My Dashboard':label}
              </a>)}
            </div>)}
          </nav>
          <main className="min-w-0 flex-1 p-4 sm:p-8">{memberContent}</main>
        </div>
      </div>:<>
      {/* Desktop Sidebar */}
      <div className="hidden md:block flex-shrink-0">
        <Sidebar approved={approved} limited={limited} memberPage={section?.id} preview={membership?.preview}
          user={user}
          pathname={pathname}
          onClose={() => {}}
          onLogout={handleLogout}
          theme={theme}
          themesEnabled={themesEnabled}
          onThemeChange={handleThemeChange}
          onThemesToggle={handleThemesToggle}
        />
      </div>

      {/* Mobile Sidebar */}
      {sidebarOpen && (
        <>
          <div
            className="fixed inset-0 bg-black/50 z-20 md:hidden"
            onClick={() => setSidebarOpen(false)}
          />
          <div ref={drawerRef} id="reseller-navigation" role="dialog" aria-modal="true" aria-label="Account navigation" className="fixed inset-y-0 left-0 z-30 max-h-[100dvh] overflow-hidden md:hidden">
            <Sidebar approved={approved} limited={limited} memberPage={section?.id} preview={membership?.preview}
              user={user}
              pathname={pathname}
              onClose={() => setSidebarOpen(false)}
              onLogout={handleLogout}
              theme={theme}
              themesEnabled={themesEnabled}
              onThemeChange={handleThemeChange}
              onThemesToggle={handleThemesToggle}
            />
          </div>
        </>
      )}

      {/* Main */}
      <div inert={sidebarOpen || undefined} style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, overflow: 'hidden' }}>

        {/* Topbar */}
        <header
          className={`${styles.topbar} bg-[#010521] flex items-center justify-between px-4 border-b border-white/5 flex-shrink-0`}
          style={{ height: '56px' }}
        >
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <button
              ref={menuButtonRef}
              aria-expanded={sidebarOpen}
              aria-controls="reseller-navigation"
              aria-label="Open navigation"
              className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-white/70 hover:bg-white/10 hover:text-white md:hidden"
              onClick={() => {
                if (window.innerWidth < 768) setSidebarOpen(!sidebarOpen)
              }}
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
              </svg>
            </button>
            <span className="truncate text-sm font-medium text-white/80">{!membership&&showProgress?'My progress':currentLabel}</span>
          </div>

          <div className="flex shrink-0 items-center gap-1 sm:gap-3">
            {membership?(!membership.preview&&<MemberBell alerts={alerts} close={()=>setSidebarOpen(false)}/>):<NotificationBell userId={user?.id} role="reseller" />}
            <span className="hidden sm:inline-flex bg-[#C9A84C]/20 text-[#C9A84C] text-xs font-semibold px-3 py-1 rounded-full border border-[#C9A84C]/30 tracking-wide">
              {membership?.tier==='reseller'?'RESELLER':limited?'MEMBER':'RESELLER'}
            </span>
            {membership&&!approved?<a href="#id" className="rounded-lg border border-white/20 px-2 py-2 text-xs text-white">Digital ID</a>:
            <div className="relative">
              <button
                aria-label="Open profile menu"
                aria-expanded={profileMenuOpen}
                onClick={() => setProfileMenuOpen(!profileMenuOpen)}
                className="w-11 h-11 overflow-hidden rounded-full bg-[#1A2F5E] border-2 border-[#C9A84C]/50 flex items-center justify-center hover:border-[#C9A84C] transition-colors">
                {user?.profile_photo ? <img src={user.profile_photo} alt="Profile" className="h-full w-full object-cover" /> : <span className="text-[#C9A84C] text-xs font-bold">{user?.full_name?.charAt(0) || 'R'}</span>}
              </button>
              {profileMenuOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setProfileMenuOpen(false)} />
                  <div className="absolute right-0 top-10 z-50 bg-white rounded-2xl shadow-xl border border-[#0D1B3E]/8 w-52 overflow-hidden">
                    <div className="px-4 py-3 border-b border-[#0D1B3E]/8 bg-[#f8f9fc]">
                      <p className="text-xs font-bold text-[#0D1B3E]">{user?.full_name || 'Reseller'}</p>
                      <p className="text-[10px] text-gray-400">@{user?.username || ''}</p>
                    </div>
                    <div className="py-1">
                      <Link href="/dashboard/reseller/profile" onClick={() => setProfileMenuOpen(false)}
                        className="flex items-center gap-3 px-4 py-2.5 hover:bg-[#f8f9fc] transition-colors">
                        <span className="text-base">👤</span>
                        <span className="text-xs text-[#0D1B3E] font-medium">Profile</span>
                      </Link>
                      <Link href="/dashboard/reseller/digital-id" onClick={() => setProfileMenuOpen(false)}
                        className="flex items-center gap-3 px-4 py-2.5 hover:bg-[#f8f9fc] transition-colors">
                        <span className="grid h-4 w-4 place-items-center rounded bg-[#7c5dba] text-[9px] font-bold text-white">ID</span>
                        <span className="text-xs text-[#0D1B3E] font-medium">Digital ID</span>
                      </Link>
                      <Link href="/dashboard/reseller/settings" onClick={() => setProfileMenuOpen(false)}
                        className="flex items-center gap-3 px-4 py-2.5 hover:bg-[#f8f9fc] transition-colors">
                        <svg aria-hidden="true" className="h-4 w-4 text-[#7c5dba]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M10.325 4.317a1.5 1.5 0 013.35 0 1.5 1.5 0 002.253.976 1.5 1.5 0 012.9 1.676 1.5 1.5 0 00.976 2.253 1.5 1.5 0 010 3.35 1.5 1.5 0 00-.976 2.253 1.5 1.5 0 01-2.9 1.676 1.5 1.5 0 00-2.253.976 1.5 1.5 0 01-3.35 0 1.5 1.5 0 00-2.253-.976 1.5 1.5 0 01-2.9-1.676 1.5 1.5 0 00-.976-2.253 1.5 1.5 0 010-3.35 1.5 1.5 0 00.976-2.253 1.5 1.5 0 012.9-1.676 1.5 1.5 0 002.253-.976z" />
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M12 15.25a3.25 3.25 0 100-6.5 3.25 3.25 0 000 6.5z" />
                        </svg>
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
            </div>}
          </div>
        </header>

        {/* Page Content */}
        <main className={styles.pageContent}>
          {tool&&pathname==='/dashboard/reseller/settings'&&<a className="mb-4 block rounded-xl bg-white p-4 font-semibold" href="/dashboard/reseller#verification">Email and identity verification (KYC) →</a>}
          {tool&&pathname==='/dashboard/reseller/orders'&&<a className="mb-4 block font-semibold" href="/dashboard/reseller#purchases">View in-store purchases →</a>}
          {tool&&pathname==='/dashboard/reseller/payouts'&&<p className="mb-4 rounded-xl bg-white p-4">Payout history · Referral withdrawals are not enabled. <a className="underline" href="/dashboard/reseller#wallet">View My Wallet</a></p>}
          {!membership && user?.activation && pathname === '/dashboard/reseller/orders' && (
            <div className="mx-auto mb-4 max-w-6xl">
              <Link className="text-sm font-semibold text-blue-700" href="/dashboard/reseller/orders/history">View purchase history →</Link>
            </div>
          )}
          {user?.referral_link&&pathname==='/dashboard/reseller'&&<InviteBanner key={user.referral_link} link={user.referral_link}/>}
          {user?.referral_link&&pathname==='/dashboard/reseller/digital-id'&&<div className="mx-auto mb-3 max-w-3xl rounded-xl bg-blue-50 p-3 text-sm text-blue-950">Use your Digital ID for purchases. <Link href="/dashboard/reseller/affiliate-link" className="font-bold underline">Open registration QR to invite members →</Link></div>}
            {!user && loadError ? <button onClick={()=>window.location.reload()}>Unable to load your membership. Retry</button> : !user ? <p role="status">Loading your membership…</p> : memberContent ? memberContent : showProgress && user.activation
            ? <Activation name={user.full_name} progress={user.activation}/> : <MembershipContext.Provider value={user.activation ?? null}>{children}</MembershipContext.Provider>}
        </main>
      </div>
      </>}
    </div>
  )
}
