'use client'

import { pendingSponsorMessage } from '@/app/lib/sponsorMessage'
import { recoverableFinancialFetch } from '@/app/lib/recoverableFinancialRequest'
import FinancialOperationRecovery from '@/app/components/registration/FinancialOperationRecovery'


// ── Generate username from full name ──
// Format: firstname + middle initial + last initial + optional number
// Example: "Juan Dela Cruz" → "juandc"
function generateUsername(fullName: string): string {
  const parts = fullName.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return ''
  if (parts.length === 1) return parts[0].replace(/[^a-z0-9]/g, '')

  const firstName = parts[0].replace(/[^a-z]/g, '')

  // Get initials of all names except first
  const initials = parts.slice(1).map((p) => p.replace(/[^a-z]/g, '')[0] || '').join('')

  return (firstName + initials).replace(/[^a-z0-9]/g, '')
}

// ── Validate username format ──
// Only letters and numbers, must start with letter
function isValidUsername(username: string): boolean {
  return /^[a-z][a-z0-9]*$/.test(username)
}

import PasswordInput from '@/app/components/ui/PasswordInput'
import { useState, useEffect, useCallback } from 'react'
import Link from 'next/link'
import Pagination, { PaginationMeta } from '@/app/components/ui/Pagination'

// ============================================================
// TYPES
// ============================================================

interface Reseller {
  id: string
  member_id: string
  full_name: string
  username: string
  email: string | null
  mobile: string
  address: string | null
  status: string
  created_at: string
  reseller_profile: {
    total_points: number
    package: { id: string; name: string; pairing_bonus_value: number } | null
  } | null
  wallet: { balance: number } | null
  has_higher_package: boolean
  upgrade_history: Array<{
    id: string
    from_package_name_snapshot: string
    to_package_name_snapshot: string
    customer_payment: number
    created_at: string
  }>
}

interface ResellerSummary { total: number; active: number; inactive: number }
interface PackageFilter { id: string; name: string; pairing_bonus_value: number }

function formatDate(value: string) {
  return new Intl.DateTimeFormat('en-PH', { year: 'numeric', month: 'short', day: 'numeric' }).format(new Date(value))
}

function ResellerDetailsModal({ reseller, onClose }: { reseller: Reseller; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 px-4" role="dialog" aria-modal="true" aria-label={`Details for ${reseller.full_name}`}>
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white shadow-2xl">
        <div className="sticky top-0 flex items-start justify-between bg-[#010521] px-6 py-4">
          <div><h2 className="text-base font-bold text-white">Reseller Details</h2><p className="mt-0.5 text-xs text-white/60">{reseller.full_name} · @{reseller.username}</p></div>
          <button onClick={onClose} className="text-xl text-white/60 hover:text-white" aria-label="Close details">✕</button>
        </div>
        <div className="space-y-5 p-6 text-sm">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {[
              ['Member ID', reseller.member_id],
              ['Current Package', reseller.reseller_profile?.package?.name || '—'],
              ['Date Registered', formatDate(reseller.created_at)],
              ['Account Status', reseller.status === 'active' ? 'Active' : 'Inactive'],
              ['Mobile', reseller.mobile || '—'],
              ['Email', reseller.email || '—'],
              ['Address', reseller.address || '—'],
              ['Wallet Balance', `₱${Number(reseller.wallet?.balance || 0).toLocaleString('en-PH', { minimumFractionDigits: 2 })}`],
            ].map(([label, value]) => <div key={label} className="rounded-xl bg-[#F4F6FA] px-4 py-3"><p className="text-xs font-semibold uppercase tracking-wide text-gray-400">{label}</p><p className="mt-1 break-words font-semibold text-[#0D1B3E]">{value}</p></div>)}
          </div>
          <div>
            <h3 className="font-bold text-[#0D1B3E]">Package Upgrade History</h3>
            {reseller.upgrade_history.length === 0 ? <p className="mt-2 rounded-xl bg-[#F4F6FA] px-4 py-4 text-gray-500">No package upgrades yet.</p> : (
              <div className="mt-2 space-y-2">{reseller.upgrade_history.map((upgrade) => <div key={upgrade.id} className="flex flex-col justify-between gap-2 rounded-xl border border-[#0D1B3E]/10 px-4 py-3 sm:flex-row sm:items-center"><div><p className="font-semibold text-[#0D1B3E]">{upgrade.from_package_name_snapshot} → {upgrade.to_package_name_snapshot}</p><p className="text-xs text-gray-500">{formatDate(upgrade.created_at)}</p></div><p className="font-bold text-[#9a6f1e]">₱{upgrade.customer_payment.toLocaleString('en-PH', { minimumFractionDigits: 2 })}</p></div>)}</div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

interface VerifiedPin {
  id: string
  pin_code: string
  package: { id: string; name: string; price: number } | null
}

interface UpgradePackage {
  id: string
  name: string
  price: number
  pairing_bonus_value: number
}

interface VerifiedReferral {
  id: string
  full_name: string
  username: string
  package: string | null
  is_hiroma_node: boolean
  daily_referral_count: number
  daily_cap_reached: boolean
  left_available: boolean
  right_available: boolean
  left_is_direct: boolean
  right_is_direct: boolean
  node_id: string
}

interface TreeNode {
  id: string
  user_id: string
  username: string
  full_name: string
  position: string | null
  left_available: boolean
  right_available: boolean
  left_child: TreeNode | null
  right_child: TreeNode | null
  depth: number
}

interface AvailableSlot {
  node_id:    string
  user_id:    string
  full_name:  string
  username:   string
  package:    string
  left_open:  boolean
  right_open: boolean
}

interface SelectedSlot {
  parent_node_id: string
  position: 'left' | 'right'
  parent_username: string
}

const PAGE_SIZE = 15

// ============================================================
// VISUAL TREE NODE COMPONENT
// ============================================================

function TreeNodeCard({
  node,
  onSelectSlot,
  selectedSlot,
  depth,
}: {
  node: TreeNode
  onSelectSlot: (slot: SelectedSlot) => void
  selectedSlot: SelectedSlot | null
  depth: number
}) {
  const isLeftSelected = selectedSlot?.parent_node_id === node.id && selectedSlot?.position === 'left'
  const isRightSelected = selectedSlot?.parent_node_id === node.id && selectedSlot?.position === 'right'

  return (
    <div className="flex flex-col items-center gap-1">
      {/* Node */}
      <div className="bg-[#010521] rounded-lg px-3 py-2 text-center min-w-[90px]">
        <p className="text-white text-xs font-semibold truncate max-w-[80px]">
          @{node.username}
        </p>
        <p className="text-white/40 text-xs truncate max-w-[80px]">
          {node.full_name.split(' ')[0]}
        </p>
      </div>

      {/* Children row */}
      <div className="flex gap-3 items-start">

        {/* Left side */}
        <div className="flex flex-col items-center gap-1">
          <div className="w-px h-3 bg-[#010521]/20" />
          {node.left_available ? (
            // Empty left slot — clickable
            <button
              onClick={() => onSelectSlot({
                parent_node_id: node.id,
                position: 'left',
                parent_username: node.username,
              })}
              className={`border-2 border-dashed rounded-lg px-3 py-2 text-center min-w-[90px] transition-all cursor-pointer ${
                isLeftSelected
                  ? 'border-[#C9A84C] bg-[#fef9ee]'
                  : 'border-[#C9A84C]/40 hover:border-[#C9A84C] hover:bg-[#fef9ee]/50'
              }`}
            >
              <p className="text-lg font-bold" style={{ color: isLeftSelected ? '#C9A84C' : '#c0c8d8' }}>L</p>
              <p className={`text-xs font-medium ${isLeftSelected ? 'text-[#C9A84C]' : 'text-gray-400'}`}>
                {isLeftSelected ? '✓ Selected' : 'Open slot'}
              </p>
            </button>
          ) : node.left_child ? (
            // Has a child — go deeper
            <TreeNodeCard
              node={node.left_child}
              onSelectSlot={onSelectSlot}
              selectedSlot={selectedSlot}
              depth={depth + 1}
            />
          ) : null}
        </div>

        {/* Right side */}
        <div className="flex flex-col items-center gap-1">
          <div className="w-px h-3 bg-[#010521]/20" />
          {node.right_available ? (
            // Empty right slot — clickable
            <button
              onClick={() => onSelectSlot({
                parent_node_id: node.id,
                position: 'right',
                parent_username: node.username,
              })}
              className={`border-2 border-dashed rounded-lg px-3 py-2 text-center min-w-[90px] transition-all cursor-pointer ${
                isRightSelected
                  ? 'border-[#C9A84C] bg-[#fef9ee]'
                  : 'border-[#C9A84C]/40 hover:border-[#C9A84C] hover:bg-[#fef9ee]/50'
              }`}
            >
              <p className="text-lg font-bold" style={{ color: isRightSelected ? '#C9A84C' : '#c0c8d8' }}>R</p>
              <p className={`text-xs font-medium ${isRightSelected ? 'text-[#C9A84C]' : 'text-gray-400'}`}>
                {isRightSelected ? '✓ Selected' : 'Open slot'}
              </p>
            </button>
          ) : node.right_child ? (
            // Has a child — go deeper
            <TreeNodeCard
              node={node.right_child}
              onSelectSlot={onSelectSlot}
              selectedSlot={selectedSlot}
              depth={depth + 1}
            />
          ) : null}
        </div>

      </div>
    </div>
  )
}

// ============================================================
// UPGRADE MODAL
// ============================================================

function UpgradeModal({
  reseller,
  onClose,
  onSuccess,
}: {
  reseller: any
  onClose: () => void
  onSuccess: () => void
}) {
  const [pinInput, setPinInput]     = useState('')
  const [pinData, setPinData]       = useState<VerifiedPin | null>(null)
  const [pinError, setPinError]     = useState('')
  const [pinLoading, setPinLoading] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError]           = useState('')
  const [success, setSuccess]       = useState('')
  const [packages, setPackages] = useState<UpgradePackage[]>([])
  const [targetPackageId, setTargetPackageId] = useState('')
  const [packagesLoading, setPackagesLoading] = useState(true)

  useEffect(() => {
    fetch(`/api/city/packages?upgrade_for=${encodeURIComponent(reseller.id)}`, { cache: 'no-store' })
      .then(async (response) => ({ ok: response.ok, data: await response.json() }))
      .then(({ ok, data }) => {
        if (!ok) throw new Error(data.error || 'Unable to load packages.')
        const currentPackageId = reseller.reseller_profile?.package?.id
        const currentPoints = Number(reseller.reseller_profile?.package?.pairing_bonus_value || 0)
        setPackages((data.packages || []).filter((pkg: UpgradePackage) => (
          pkg.id !== currentPackageId && Number(pkg.pairing_bonus_value) > currentPoints
        )))
      })
      .catch(() => setPinError('Unable to load available upgrade packages.'))
      .finally(() => setPackagesLoading(false))
  }, [reseller.id, reseller.reseller_profile?.package?.id, reseller.reseller_profile?.package?.pairing_bonus_value])

  const verifyUpgradePin = async () => {
    if (!targetPackageId) { setPinError('Please select the target upgrade package first.'); return }
    if (!pinInput.trim()) { setPinError('Please enter an Upgrade PIN code.'); return }
    setPinLoading(true); setPinError('')
    const res = await fetch('/api/city/pins/verify-upgrade', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin_code: pinInput.trim().toUpperCase(), reseller_id: reseller.id, target_package_id: targetPackageId }),
    })
    const data = await res.json()
    setPinLoading(false)
    if (!res.ok) { setPinError(data.error || 'Invalid PIN.') }
    else { setPinData(data.pin) }
  }

  const handleUpgrade = async () => {
    if (!pinData) return
    setSubmitting(true); setError('')
    try {
    const res = await recoverableFinancialFetch('/api/city/resellers/upgrade', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reseller_id: reseller.id, new_pin_id: pinData.id, target_package_id: targetPackageId }),
    })
    const data = await res.json()
    if (res.ok) { setSuccess(data.message || 'Upgrade successful!'); setTimeout(() => { onSuccess(); onClose() }, 2000) }
    else { setError(data.error || 'Something went wrong.') }
    } catch (error) { setError(error instanceof Error ? error.message : 'Unable to confirm upgrade. Check transaction recovery.') }
    finally { setSubmitting(false) }
  }

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center px-4">
      <div className="bg-white rounded-2xl w-full max-w-md shadow-2xl overflow-hidden">
        <div className="bg-[#010521] px-6 py-4 flex items-center justify-between">
          <div>
            <h2 className="text-white font-semibold text-sm">Upgrade Package</h2>
            <p className="text-white/40 text-xs mt-0.5">{reseller.full_name} · @{reseller.username}</p>
          </div>
          <button onClick={onClose} className="text-white/50 hover:text-white text-lg">✕</button>
        </div>
        <div className="p-6 space-y-4">
          <div className="bg-[#F0F2F8] rounded-xl px-4 py-3">
            <p className="text-xs text-gray-400 mb-1">Current package</p>
            <p className="text-sm font-semibold text-[#0D1B3E]">{reseller.reseller_profile?.package?.name || '—'}</p>
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#0D1B3E] mb-1.5">Target upgrade package <span className="text-[#C9A84C]">*</span></label>
            <select value={targetPackageId} disabled={packagesLoading}
              onChange={(event) => { setTargetPackageId(event.target.value); setPinInput(''); setPinData(null); setPinError(''); setError('') }}
              className="w-full bg-[#F0F2F8] border border-[#0D1B3E]/15 rounded-lg px-3 py-2.5 text-sm font-semibold text-[#0D1B3E] outline-none focus:border-[#C9A84C] disabled:opacity-60">
              <option value="">{packagesLoading ? 'Loading upgrade packages...' : 'Select a higher package'}</option>
              {packages.map((pkg) => <option key={pkg.id} value={pkg.id}>{pkg.name}</option>)}
            </select>
            {!packagesLoading && packages.length === 0 && <p className="mt-1 text-xs text-[#9a6f1e]">No higher active package is currently available.</p>}
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#0D1B3E] mb-1.5">Upgrade Package PIN <span className="text-[#C9A84C]">*</span></label>
            <div className="flex gap-2">
              <input value={pinInput} onChange={(e) => { setPinInput(e.target.value.toUpperCase()); setPinError(''); setPinData(null) }}
                disabled={!targetPackageId} onKeyDown={(e) => e.key === 'Enter' && verifyUpgradePin()} placeholder={targetPackageId ? 'Enter Upgrade PIN code' : 'Select target package first'}
                className="flex-1 bg-[#F0F2F8] border border-[#0D1B3E]/15 rounded-lg px-3 py-2 text-sm font-mono text-[#0D1B3E] outline-none focus:border-[#C9A84C] uppercase tracking-wider" />
              <button onClick={verifyUpgradePin} disabled={pinLoading || !targetPackageId || !pinInput.trim()}
                className="bg-[#010521] text-white text-xs rounded-lg px-4 hover:bg-[#162850] disabled:opacity-50">
                {pinLoading ? '...' : 'Verify'}
              </button>
            </div>
            {pinError && <p className="text-xs text-[#a03030] mt-1">{pinError}</p>}
          </div>
          {pinData && (
            <div className="bg-[#e8f7ef] border border-[#1a7a4a]/30 rounded-xl px-4 py-3">
              <p className="text-xs text-[#1a7a4a] font-semibold">✓ PIN verified</p>
              <p className="text-xs text-gray-500 mt-1">New package: <strong>{pinData.package?.name}</strong> · ₱{Number(pinData.package?.price || 0).toLocaleString()}</p>
              <p className="text-xs text-gray-400 mt-0.5">Only the <strong>difference in points</strong> will be added to the upline</p>
            </div>
          )}
          {error   && <p className="text-xs text-[#a03030] bg-[#fdecea] px-3 py-2 rounded-lg">{error}</p>}
          {success && <p className="text-xs text-[#1a7a4a] bg-[#e8f7ef] px-3 py-2 rounded-lg">✓ {success}</p>}
          <div className="flex gap-2 pt-1">
            <button onClick={onClose} className="flex-1 bg-[#F0F2F8] text-[#0D1B3E] text-sm rounded-lg py-2.5 hover:bg-[#e4e7f0]">Cancel</button>
            <button onClick={handleUpgrade} disabled={!pinData || submitting}
              className="flex-1 bg-[#C9A84C] text-[#0D1B3E] font-semibold text-sm rounded-lg py-2.5 hover:bg-[#E8C96A] disabled:opacity-50">
              {submitting ? 'Upgrading...' : 'Confirm Upgrade'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

// ============================================================
// MAIN PAGE
// ============================================================

export default function CityResellersPage() {
  // List state
  const [resellers, setResellers] = useState<Reseller[]>([])
  const [meta, setMeta] = useState<PaginationMeta>({
    total: 0, page: 1, pageSize: PAGE_SIZE, totalPages: 1,
  })
  const [loading, setLoading] = useState(true)
  const [page, setPage] = useState(1)
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [packageFilter, setPackageFilter] = useState('all')
  const [sort, setSort] = useState('newest')
  const [summary, setSummary] = useState<ResellerSummary>({ total: 0, active: 0, inactive: 0 })
  const [packageOptions, setPackageOptions] = useState<PackageFilter[]>([])
  const [viewingReseller, setViewingReseller] = useState<Reseller | null>(null)

  // Modal state
  const [showForm, setShowForm] = useState(false)
  const [step, setStep] = useState<1 | 2 | 3>(1)

  const [upgradingReseller, setUpgradingReseller] = useState<any>(null)

  // Step 1 — PIN
  const [pinInput, setPinInput] = useState('')
  const [pinData, setPinData] = useState<VerifiedPin | null>(null)
  const [pinError, setPinError] = useState('')
  const [pinLoading, setPinLoading] = useState(false)

  // Step 2 — Referral & placement
  const [referralInput, setReferralInput] = useState('')
  const [referralData, setReferralData] = useState<VerifiedReferral | null>(null)
  const [referralError, setReferralError] = useState('')
  const [referralLoading, setReferralLoading] = useState(false)
  const [direction, setDirection] = useState<'left' | 'right' | null>(null)
  const [treeData, setTreeData] = useState<TreeNode | null>(null)
  const [treeLoading, setTreeLoading] = useState(false)
  const [selectedSlot, setSelectedSlot] = useState<SelectedSlot | null>(null)
  const [directAvailable, setDirectAvailable] = useState(false)

  // Available slots — searchable dropdown
  const [availableSlots, setAvailableSlots]     = useState<AvailableSlot[]>([])
  const [slotSearch, setSlotSearch]             = useState('')
  const [slotDropdownOpen, setSlotDropdownOpen] = useState(false)
  const [slotsLoading, setSlotsLoading]         = useState(false)

  // Step 3 — Details
  const [form, setForm] = useState({
    full_name: '',
    username: '',
    email: '',
    mobile: '',
    address: '',
    password: '',
    confirmPassword: '',
  })
  const [nameCapInfo, setNameCapInfo] = useState<{ count: number; max: number; remaining: number } | null>(null)
  const [regions, setRegions]         = useState<{ code: string; name: string }[]>([])
  const [provinces, setProvinces]     = useState<{ code: string; name: string }[]>([])
  const [cityMunis, setCityMunis]     = useState<{ code: string; name: string }[]>([])
  const [loadingProv, setLoadingProv] = useState(false)
  const [loadingCity, setLoadingCity] = useState(false)
  const [location, setLocation]       = useState({ region_code: '', region_name: '', province_code: '', province_name: '', city_muni_code: '', city_muni_name: '', street: '' })
  const [usernameAvailable, setUsernameAvailable] = useState<boolean | null>(null)
  const [usernameEdited, setUsernameEdited] = useState(false)
  const [formLoading, setFormLoading] = useState(false)
  const [formError, setFormError] = useState('')
  const [formSuccess, setFormSuccess] = useState('')
  const [successData, setSuccessData] = useState<{
    full_name: string
    username:  string
    package: {
      name:           string
      pin_price:      number
      products_total: number
      acquisition_cost: number
      registration_profit: number
      total_price:    number
      products:       { name: string; type: string; quantity: number; srp: number; subtotal: number }[]
    } | null
  } | null>(null)

  // Auto-generate username from full_name (only if user hasn't manually edited it)
  useEffect(() => {
    if (usernameEdited) return
    if (!form.full_name.trim()) return
    const generated = generateUsername(form.full_name)
    setForm((f) => ({ ...f, username: generated }))
    setUsernameAvailable(null)
  }, [form.full_name, usernameEdited])

  useEffect(() => {
    fetch('https://psgc.gitlab.io/api/regions/')
      .then((r) => r.json())
      .then((data) => setRegions(data.map((r: any) => ({ code: r.code, name: r.name })).sort((a: any, b: any) => a.name.localeCompare(b.name))))
      .catch(() => {})
  }, [])

  useEffect(() => {
    if (!location.region_code) { setProvinces([]); setCityMunis([]); return }
    setLoadingProv(true)
    fetch(`https://psgc.gitlab.io/api/regions/${location.region_code}/provinces/`)
      .then((r) => r.json())
      .then((data) => setProvinces(data.map((p: any) => ({ code: p.code, name: p.name })).sort((a: any, b: any) => a.name.localeCompare(b.name))))
      .catch(() => setProvinces([]))
      .finally(() => setLoadingProv(false))
    setLocation((l) => ({ ...l, province_code: '', province_name: '', city_muni_code: '', city_muni_name: '' }))
    setCityMunis([])
  }, [location.region_code])

  useEffect(() => {
    if (!location.province_code) { setCityMunis([]); return }
    setLoadingCity(true)
    fetch(`https://psgc.gitlab.io/api/provinces/${location.province_code}/cities-municipalities/`)
      .then((r) => r.json())
      .then((data) => setCityMunis(data.map((c: any) => ({ code: c.code, name: c.name })).sort((a: any, b: any) => a.name.localeCompare(b.name))))
      .catch(() => setCityMunis([]))
      .finally(() => setLoadingCity(false))
    setLocation((l) => ({ ...l, city_muni_code: '', city_muni_name: '' }))
  }, [location.province_code])

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest('.slot-dropdown-container')) setSlotDropdownOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  // Debounce search
  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchInput), 400)
    return () => clearTimeout(timer)
  }, [searchInput])

  useEffect(() => { setPage(1) }, [search, statusFilter, packageFilter, sort])

  // Fetch resellers
  const fetchResellers = useCallback(() => {
    setLoading(true)
    const params = new URLSearchParams({
      page: String(page),
      pageSize: String(PAGE_SIZE),
      ...(search && { search }),
      status: statusFilter,
      package: packageFilter,
      sort,
    })
    fetch(`/api/city/resellers?${params}`)
      .then((r) => r.json())
      .then((data) => {
        setResellers(data.resellers || [])
        setMeta(data.meta || { total: 0, page: 1, pageSize: PAGE_SIZE, totalPages: 1 })
        setSummary(data.summary || { total: 0, active: 0, inactive: 0 })
        setPackageOptions(data.packageOptions || [])
      })
      .finally(() => setLoading(false))
  }, [page, search, statusFilter, packageFilter, sort])

  useEffect(() => { fetchResellers() }, [fetchResellers])

  // Reset
  const resetForm = () => {
    setShowForm(false)
    setStep(1)
    setPinInput('')
    setPinData(null)
    setPinError('')
    setReferralInput('')
    setReferralData(null)
    setReferralError('')
    setDirection(null)
    setTreeData(null)
    setSelectedSlot(null)
    setDirectAvailable(false)
    setAvailableSlots([]); setSlotSearch(''); setSlotDropdownOpen(false)
    setForm({ full_name: '', username: '', email: '', mobile: '', address: '', password: '', confirmPassword: '' })
    setLocation({ region_code: '', region_name: '', province_code: '', province_name: '', city_muni_code: '', city_muni_name: '', street: '' })
    setProvinces([]); setCityMunis([])
    setLocation({ region_code: '', region_name: '', province_code: '', province_name: '', city_muni_code: '', city_muni_name: '', street: '' })
    setProvinces([]); setCityMunis([])
    setNameCapInfo(null)
    setUsernameAvailable(null)
    setFormError('')
    setFormSuccess('')
  }

  // Step 1 — Verify PIN
  const verifyPin = async () => {
    if (!pinInput.trim()) { setPinError('Please enter a PIN code.'); return }
    setPinLoading(true)
    setPinError('')
    const res = await fetch('/api/city/pins/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin_code: pinInput.trim().toUpperCase() }),
    })
    const data = await res.json()
    if (!res.ok) { setPinError(data.error || 'Invalid PIN.') }
    else { setPinData(data.pin); setStep(2) }
    setPinLoading(false)
  }

  // Step 2 — Verify referral
  const verifyReferral = async () => {
    if (!referralInput.trim()) { setReferralError('Please enter a referral username.'); return }
    setReferralLoading(true)
    setReferralError('')
    setReferralData(null)
    setDirection(null)
    setTreeData(null)
    setSelectedSlot(null)

    const res = await fetch('/api/city/resellers/verify-referral', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: referralInput.trim().toLowerCase() }),
    })
    const data = await res.json()
    if (!res.ok) { setReferralError(data.error || 'Referral not found.'); setReferralLoading(false); return }
    setReferralData(data.reseller)

    setSlotsLoading(true)
    const slotsRes = await fetch(`/api/city/resellers/available-slots?referrer=${referralInput.trim().toLowerCase()}`)
    const slotsData = await slotsRes.json()
    setAvailableSlots(slotsData.slots || [])
    setSlotsLoading(false)
    setReferralLoading(false)
  }

  // Load tree when direction is selected
  const selectDirection = async (dir: 'left' | 'right') => {
    if (!referralData) return
    setDirection(dir)
    setSelectedSlot(null)
    setTreeData(null)
    setDirectAvailable(false)
    setTreeLoading(true)

    const res = await fetch(
      `/api/city/resellers/tree-nodes?node_id=${referralData.node_id}&direction=${dir}`
    )
    const data = await res.json()

    if (data.direct_available) {
      // Direct slot is open — auto select it
      setDirectAvailable(true)
      setSelectedSlot({
        parent_node_id: referralData.node_id,
        position: dir,
        parent_username: referralData.username,
      })
    } else {
      setDirectAvailable(false)
      setTreeData(data.tree)
    }
    setTreeLoading(false)
  }

  // Build full address from PSGC selections
  const fullAddress = [location.street, location.city_muni_name, location.province_name, location.region_name]
    .filter(Boolean).join(', ')

  const proceedToStep3 = () => {
    if (!selectedSlot) { setReferralError('Please select a placement slot.'); return }
    setReferralError('')
    setStep(3)
  }

  // Check name cap
  const checkNameCap = async (name: string) => {
    if (!name.trim() || name.trim().length < 3) return
    const res = await fetch('/api/city/resellers/check-name', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
      body: JSON.stringify({ name: name.trim() }),
    })
    const data = await res.json()
    setNameCapInfo(data)
  }

  // Check username
  const checkUsername = async (uname: string) => {
    if (!uname.trim() || uname.trim().length < 3) return
    const res = await fetch(`/api/city/resellers/check-username?username=${encodeURIComponent(uname.trim().toLowerCase())}`)
    const data = await res.json()
    setUsernameAvailable(data.available)
  }

  // Step 3 — Register
  const handleRegister = async () => {
    if (!form.full_name || !form.username || !form.mobile || !form.password) {
      setFormError('Please fill in all required fields.')
      return
    }
    if (!isValidUsername(form.username.toLowerCase())) {
      setFormError('Username must start with a letter and contain only letters and numbers.')
      return
    }
    // Enforce format: must follow firstname+initials pattern (allow numbers at end)
    const expectedBase = generateUsername(form.full_name)
    const usernameWithoutNumbers = form.username.toLowerCase().replace(/[0-9]+$/, '')
    if (usernameWithoutNumbers !== expectedBase) {
      setFormError(`Username must follow the format: "${expectedBase}" or "${expectedBase}1", "${expectedBase}2", etc.`)
      return
    }
    if (form.password !== form.confirmPassword) {
      setFormError('Passwords do not match.')
      return
    }
    if (form.password.length < 6) {
      setFormError('Password must be at least 6 characters.')
      return
    }
    if (nameCapInfo && nameCapInfo.remaining === 0) {
      setFormError(`Maximum accounts reached for the name "${form.full_name}".`)
      return
    }
    if (usernameAvailable === false) {
      setFormError('Username is already taken.')
      return
    }
    if (!selectedSlot) {
      setFormError('No placement slot selected.')
      return
    }

    setFormLoading(true)
    setFormError('')

    try {
    const res = await recoverableFinancialFetch('/api/city/resellers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        full_name: form.full_name,
        username: form.username.toLowerCase(),
        email: form.email,
        mobile: form.mobile,
        address: fullAddress || form.address,
        password: form.password,
        pin_id: pinData?.id,
        referrer_username: referralData?.username,
        actual_parent_node_id: selectedSlot.parent_node_id,
        actual_position: selectedSlot.position,
      }),
    })
    const data = await res.json()

    if (!res.ok) {
      setFormError(data.error || 'Registration failed.')
    } else {
      setSuccessData({
        full_name: data.reseller.full_name,
        username:  data.reseller.username,
        package:   data.package || null,
      })
      fetchResellers()
      resetForm()
    }
    } catch (error) { setFormError(error instanceof Error ? error.message : 'Unable to confirm registration. Check transaction recovery.') }
    finally { setFormLoading(false) }

  }

  // ============================================================
  // RENDER
  // ============================================================

  return (
    <div className="max-w-7xl mx-auto">
      <FinancialOperationRecovery />

      {/* Header */}
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-[#0D1B3E]">My resellers</h1>
          <p className="text-sm text-gray-400 mt-0.5">Register and manage resellers in your city</p>
        </div>
        <Link href="/dashboard/city/resellers/register"
          className="bg-[#C9A84C] text-[#0D1B3E] text-xs font-semibold rounded-lg px-4 py-2 hover:bg-[#E8C96A] transition-colors">
          + Register reseller
        </Link>
      </div>

      {/* Summary Cards */}
      <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { label: 'Total Resellers', value: summary.total.toLocaleString(), icon: '👥', color: '#0D1B3E' },
          { label: 'Filtered Results', value: meta.total.toLocaleString(), icon: '📄', color: '#9a6f1e' },
          { label: 'Active', value: summary.active.toLocaleString(), icon: '✅', color: '#187443' },
          { label: 'Inactive', value: summary.inactive.toLocaleString(), icon: '⚠️', color: '#b9383e' },
        ].map((s) => (
          <div key={s.label} className="rounded-xl border p-4 hover:shadow-lg hover:-translate-y-0.5 transition-all"
            style={{ borderColor: s.color, backgroundColor: s.color, color: '#fff' }}>
            <div className="flex items-center justify-between mb-2">
              <p className="text-xs font-bold text-white/95 uppercase tracking-wide" style={{ textShadow: '0 1px 2px rgba(0,0,0,.45)' }}>{s.label}</p>
              <span className="flex h-9 w-9 items-center justify-center rounded-xl text-lg" style={{ backgroundColor: '#FFFFFF24' }}>{s.icon}</span>
            </div>
            <p className="text-xl font-extrabold text-white" style={{ textShadow: '0 2px 3px rgba(0,0,0,.45)' }}>{s.value}</p>
          </div>
        ))}
      </div>

      {/* Search + List */}
      <div className="bg-white rounded-2xl border border-[#0D1B3E]/8 overflow-x-auto">
        {/* Search bar */}
        <div className="flex flex-col gap-3 px-4 py-3 border-b border-[#0D1B3E]/8 lg:flex-row lg:items-center">
          <div className="flex items-center gap-2 flex-1 bg-[#f8f9fc] border border-[#0D1B3E]/10 rounded-xl px-3 py-2 focus-within:border-[#C9A84C] transition-colors">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" className="text-gray-300 flex-shrink-0">
              <circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/>
            </svg>
            <input value={searchInput} onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search by name or username..."
              className="flex-1 bg-transparent text-sm text-[#0D1B3E] outline-none placeholder:text-gray-300" />
          </div>
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} aria-label="Filter by status" className="w-full rounded-xl border border-[#0D1B3E]/10 bg-[#f8f9fc] px-3 py-2 text-xs font-semibold text-[#0D1B3E] lg:w-auto"><option value="all">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option></select>
          <select value={packageFilter} onChange={(e) => setPackageFilter(e.target.value)} aria-label="Filter by package" className="w-full rounded-xl border border-[#0D1B3E]/10 bg-[#f8f9fc] px-3 py-2 text-xs font-semibold text-[#0D1B3E] lg:w-auto"><option value="all">All packages</option>{packageOptions.map((pkg) => <option key={pkg.id} value={pkg.id}>{pkg.name}</option>)}</select>
          <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort resellers" className="w-full rounded-xl border border-[#0D1B3E]/10 bg-[#f8f9fc] px-3 py-2 text-xs font-semibold text-[#0D1B3E] lg:w-auto"><option value="newest">Newest first</option><option value="oldest">Oldest first</option><option value="name_asc">Name A–Z</option><option value="name_desc">Name Z–A</option></select>
        </div>

        {/* Column headers */}
        <div className="hidden min-w-[1120px] px-5 py-2.5 bg-[#f8f9fc] border-b border-[#0D1B3E]/8 md:grid md:grid-cols-[minmax(170px,1.2fr)_minmax(115px,.8fr)_90px_110px_minmax(220px,1.4fr)_90px_230px] md:gap-3">
          {['Reseller', 'Mobile', 'Package', 'Registered', 'Address', 'Status', 'Actions'].map((h) => (
            <p key={h} className="text-[10px] text-gray-400 uppercase tracking-wide font-semibold">{h}</p>
          ))}
        </div>

        {loading ? (
          <div className="px-4 py-12 text-center">
            <div className="w-6 h-6 border-2 border-[#C9A84C] border-t-transparent rounded-full animate-spin mx-auto mb-2" />
            <p className="text-gray-400 text-sm">Loading...</p>
          </div>
        ) : resellers.length === 0 ? (
          <div className="px-4 py-12 text-center">
            <span className="text-4xl block mb-3">👥</span>
            <p className="text-gray-400 text-sm mb-2">No resellers found</p>
            <button onClick={() => setShowForm(true)} className="text-xs text-[#C9A84C] hover:underline font-medium">Register your first reseller →</button>
          </div>
        ) : (
          resellers.map((r) => (
            <div key={r.id} className="grid min-w-0 grid-cols-1 gap-3 px-5 py-4 border-b border-[#0D1B3E]/5 hover:bg-[#f8f9fc] transition-colors items-center md:min-w-[1120px] md:grid-cols-[minmax(170px,1.2fr)_minmax(115px,.8fr)_90px_110px_minmax(220px,1.4fr)_90px_230px] md:gap-3">
              {/* Reseller */}
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-full bg-[#010521] flex items-center justify-center text-white text-xs font-bold flex-shrink-0">
                  {r.full_name.charAt(0).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#0D1B3E] truncate">{r.full_name}</p>
                  <p className="text-[10px] text-gray-400">@{r.username}</p>
                </div>
              </div>
              {/* Mobile */}
              <div className="flex min-w-0 items-center gap-1.5">
                <span className="w-24 flex-shrink-0 text-[10px] font-bold uppercase tracking-wide text-gray-400 md:hidden">Mobile</span>
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="text-gray-300 flex-shrink-0">
                  <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07A19.5 19.5 0 0 1 4.69 13.5 19.79 19.79 0 0 1 1.58 5a2 2 0 0 1 1.95-2.18h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L7.91 10.09a16 16 0 0 0 6 6l.92-.92a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z"/>
                </svg>
                <p className="text-xs text-gray-500">{r.mobile || '—'}</p>
              </div>
              {/* Package */}
              <div className="flex items-center md:block">
                <span className="w-24 flex-shrink-0 text-[10px] font-bold uppercase tracking-wide text-gray-400 md:hidden">Package</span>
                <span className="text-[10px] bg-[#fef6e4] text-[#9a6f1e] px-2 py-1 rounded-full font-medium">
                  {r.reseller_profile?.package?.name || '—'}
                </span>
              </div>
              <div className="flex items-center"><span className="w-24 flex-shrink-0 text-[10px] font-bold uppercase tracking-wide text-gray-400 md:hidden">Registered</span><p className="text-xs font-medium text-gray-500">{formatDate(r.created_at)}</p></div>
              {/* Address */}
              <div className="flex items-center gap-1.5">
                <span className="w-24 flex-shrink-0 text-[10px] font-bold uppercase tracking-wide text-gray-400 md:hidden">Address</span>
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="text-gray-300 flex-shrink-0">
                  <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/>
                </svg>
                <p className="min-w-0 truncate text-xs text-gray-500" title={r.address || undefined}>{r.address || '—'}</p>
              </div>

              {/* Status */}
              <div className="flex items-center md:block">
                <span className="w-24 flex-shrink-0 text-[10px] font-bold uppercase tracking-wide text-gray-400 md:hidden">Status</span>
                <span className={`inline-flex items-center gap-1 text-[10px] px-2 py-1 rounded-full font-semibold ${r.status === 'active' ? 'bg-[#e8f7ef] text-[#1a7a4a]' : 'bg-[#fdecea] text-[#a03030]'}`}>
                  <span className={`w-1.5 h-1.5 rounded-full ${r.status === 'active' ? 'bg-[#1a7a4a]' : 'bg-[#a03030]'}`} />
                  {r.status === 'active' ? 'Active' : 'Inactive'}
                </span>
              </div>
              {/* Clear action label prevents accidental package upgrades. */}
              <div className="flex w-full flex-col gap-2 sm:flex-row md:w-[230px] md:items-center md:justify-end">
                <button onClick={() => setViewingReseller(r)} className="inline-flex min-h-9 items-center justify-center whitespace-nowrap rounded-lg border border-[#0D1B3E]/15 bg-white px-2.5 py-2 text-[11px] font-bold text-[#0D1B3E] hover:bg-[#F0F2F8]">View Details</button>
                {r.has_higher_package ? <button onClick={() => setUpgradingReseller(r)} title={`Upgrade ${r.full_name}'s package`} aria-label={`Upgrade package for ${r.full_name}`}
                  className="inline-flex min-h-9 items-center justify-center gap-1 whitespace-nowrap rounded-lg border border-[#C9A84C] bg-[#C9A84C] px-2.5 py-2 text-[11px] font-bold text-[#0D1B3E] shadow-sm transition-all hover:bg-[#E8C96A] hover:border-[#E8C96A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C9A84C] focus-visible:ring-offset-2">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="17 11 12 6 7 11"/><line x1="12" y1="6" x2="12" y2="18"/>
                  </svg>
                  <span>Upgrade Package</span>
                </button> : <span className="rounded-full bg-[#e8f7ef] px-3 py-2 text-xs font-bold text-[#1a7a4a]">Highest Package</span>}
              </div>
            </div>
          ))
        )}

        <Pagination meta={meta} onPageChange={setPage} />
      </div>

      {/* ════════════ SUCCESS BANNER ════════════ */}
      {successData && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center px-4">
          <div className="bg-white rounded-2xl w-full max-w-md shadow-2xl overflow-hidden">
            <div className="bg-[#010521] px-6 py-6 text-center">
              <div className="w-16 h-16 bg-[#C9A84C]/20 border-2 border-[#C9A84C]/40 rounded-full flex items-center justify-center mx-auto mb-3">
                <svg width="32" height="32" viewBox="0 0 32 32" fill="none">
                  <path d="M6 16L13 23L26 9" stroke="#C9A84C" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
              </div>
              <h2 className="text-white font-bold text-lg">Registration Complete</h2>
              <p className="text-white/60 text-sm mt-1">
                <span className="text-[#C9A84C] font-semibold">{successData.full_name}</span> has been successfully registered
              </p>
              <p className="text-white/40 text-xs mt-0.5">@{successData.username}</p>
            </div>
            {successData.package && (
              <div className="p-5 space-y-4">
                <div className="flex items-center justify-between bg-[#fef9ee] border border-[#C9A84C]/20 rounded-xl px-4 py-3">
                  <div>
                    <p className="text-[10px] text-gray-400 uppercase tracking-wide">Package Availed</p>
                    <p className="text-sm font-bold text-[#0D1B3E]">{successData.package.name}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-[10px] text-gray-400 uppercase tracking-wide">Total Value</p>
                    <p className="text-sm font-bold text-[#C9A84C]">₱{Number(successData.package.total_price).toLocaleString()}</p>
                  </div>
                </div>
                <div className="bg-[#F0F2F8] rounded-xl px-4 py-3 space-y-2">
                  <p className="text-[10px] text-gray-400 uppercase tracking-wide font-medium mb-2">Price Breakdown</p>
                  <div className="flex justify-between text-xs">
                    <span className="text-gray-500">PIN Allocation (included)</span>
                    <span className="font-medium text-[#0D1B3E]">₱{Number(successData.package.pin_price).toLocaleString()}</span>
                  </div>
                  <div className="flex justify-between text-xs">
                    <span className="text-gray-500">Customer Payment (Products SRP)</span>
                    <span className="font-medium text-[#0D1B3E]">₱{Number(successData.package.products_total).toLocaleString()}</span>
                  </div>
                  <div className="flex justify-between text-xs">
                    <span className="text-gray-500">Product Acquisition Cost</span>
                    <span className="font-medium text-[#0D1B3E]">₱{Number(successData.package.acquisition_cost).toLocaleString()}</span>
                  </div>
                  <div className="flex justify-between text-xs">
                    <span className="text-gray-500">Registration Profit</span>
                    <span className="font-semibold text-[#1a7a4a]">₱{Number(successData.package.registration_profit).toLocaleString()}</span>
                  </div>
                  <div className="flex justify-between text-xs pt-2 border-t border-[#0D1B3E]/8 font-semibold">
                    <span className="text-[#0D1B3E]">Total Amount Paid</span>
                    <span className="text-[#C9A84C]">₱{Number(successData.package.total_price).toLocaleString()}</span>
                  </div>
                </div>
                {successData.package.products.length > 0 && (
                  <div>
                    <p className="text-[10px] text-gray-400 uppercase tracking-wide font-medium mb-2">Included Products</p>
                    <div className="space-y-1.5">
                      {successData.package.products.map((p, i) => (
                        <div key={i} className="flex items-center justify-between bg-[#F0F2F8] rounded-lg px-3 py-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className={`text-[10px] px-1.5 py-0.5 rounded flex-shrink-0 ${p.type === 'physical' ? 'bg-[#eef0f8] text-[#0D1B3E]' : 'bg-[#f0f7ff] text-[#2563eb]'}`}>{p.type}</span>
                            <div className="min-w-0">
                              <p className="text-xs font-medium text-[#0D1B3E] truncate">{p.name}</p>
                              <p className="text-[10px] text-gray-400">SRP: ₱{Number(p.srp).toLocaleString()} × {p.quantity}</p>
                            </div>
                          </div>
                          <span className="text-xs font-medium text-[#0D1B3E] ml-2">₱{Number(p.subtotal).toLocaleString()}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                <button onClick={() => setSuccessData(null)} className="w-full bg-[#C9A84C] text-[#0D1B3E] font-bold text-sm rounded-xl py-3 hover:bg-[#E8C96A] transition-colors">Done</button>
              </div>
            )}
            {!successData.package && (
              <div className="p-5">
                <button onClick={() => setSuccessData(null)} className="w-full bg-[#C9A84C] text-[#0D1B3E] font-bold text-sm rounded-xl py-3 hover:bg-[#E8C96A] transition-colors">Done</button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ════════════ UPGRADE MODAL ════════════ */}
      {upgradingReseller && (
        <UpgradeModal reseller={upgradingReseller} onClose={() => setUpgradingReseller(null)} onSuccess={fetchResellers} />
      )}
      {viewingReseller && <ResellerDetailsModal reseller={viewingReseller} onClose={() => setViewingReseller(null)} />}

      {/* ════════════ REGISTRATION MODAL ════════════ */}
      {showForm && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center px-4">
          <div className="bg-white rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">

            {/* Header */}
            <div className="bg-[#010521] px-6 py-4 flex items-center justify-between flex-shrink-0">
              <div>
                <h2 className="text-white font-semibold text-sm">Register new reseller</h2>
                <p className="text-white/40 text-xs mt-0.5">
                  Step {step} of 3 — {step === 1 ? 'Verify PIN' : step === 2 ? 'Referral & placement' : 'Reseller details'}
                </p>
              </div>
              <button onClick={resetForm} className="text-white/50 hover:text-white text-lg cursor-pointer">✕</button>
            </div>

            {/* Progress */}
            <div className="flex flex-shrink-0">
              {[1, 2, 3].map((s) => (
                <div key={s} className="flex-1 h-1 transition-all duration-300" style={{ background: s <= step ? '#C9A84C' : '#F0F2F8' }} />
              ))}
            </div>

            <div className="p-6 overflow-y-auto flex-1">

              {/* ══ STEP 1: PIN ══ */}
              {step === 1 && (
                <div className="flex flex-col gap-5">
                  <div>
                    <h3 className="text-sm font-semibold text-[#0D1B3E] mb-1">Enter the PIN code</h3>
                    <p className="text-xs text-gray-400">The new reseller must have a starter package with an unused PIN.</p>
                  </div>
                  <div>
                    <label className="block text-xs text-gray-400 mb-1.5">PIN code <span className="text-[#C9A84C]">*</span></label>
                    <input
                      value={pinInput}
                      onChange={(e) => { setPinInput(e.target.value.toUpperCase()); setPinError('') }}
                      onKeyDown={(e) => e.key === 'Enter' && verifyPin()}
                      placeholder="e.g. HRM-2026-GLD-12345"
                      className="w-full bg-[#F0F2F8] border border-[#0D1B3E]/15 rounded-lg px-3 py-2.5 text-sm font-mono text-[#0D1B3E] outline-none focus:border-[#C9A84C] tracking-wider uppercase"
                    />
                    {pinError && <div className="mt-2 bg-red-50 border border-red-200 rounded-lg px-3 py-2"><p className="text-red-500 text-xs">{pinError}</p></div>}
                  </div>
                  <button onClick={verifyPin} disabled={pinLoading || !pinInput.trim()} className="w-full bg-[#C9A84C] text-[#0D1B3E] font-semibold text-sm rounded-lg py-3 hover:bg-[#E8C96A] transition-colors disabled:opacity-60">
                    {pinLoading ? 'Verifying...' : 'Verify PIN →'}
                  </button>
                </div>
              )}

              {/* ══ STEP 2: REFERRAL & VISUAL TREE PLACEMENT ══ */}
              {step === 2 && (
                <div className="flex flex-col gap-4">

                  {/* PIN confirmed */}
                  <div className="bg-[#e8f7ef] border border-[#1a7a4a]/30 rounded-lg px-4 py-3">
                    <p className="text-xs text-[#1a7a4a] font-semibold">✓ PIN: {pinData?.pin_code}</p>
                    <p className="text-xs text-gray-400 mt-0.5">Package: {pinData?.package?.name} · ₱{Number(pinData?.package?.price || 0).toLocaleString()}</p>
                  </div>

                  {/* Referral input */}
                  <div>
                    <label className="block text-xs text-gray-400 mb-1.5">Referrer&apos;s username <span className="text-[#C9A84C]">*</span></label>
                    <div className="flex gap-2">
                      <input
                        value={referralInput}
                        onChange={(e) => {
                          setReferralInput(e.target.value.toLowerCase())
                          setReferralError('')
                          setReferralData(null)
                          setDirection(null)
                          setTreeData(null)
                          setSelectedSlot(null)
                          setAvailableSlots([]); setSlotSearch('')
                        }}
                        onKeyDown={(e) => e.key === 'Enter' && verifyReferral()}
                        placeholder="Enter referrer's username"
                        className="flex-1 bg-[#F0F2F8] border border-[#0D1B3E]/15 rounded-lg px-3 py-2 text-sm text-[#0D1B3E] outline-none focus:border-[#C9A84C]"
                      />
                      <button
                        onClick={verifyReferral}
                        disabled={referralLoading || !referralInput.trim()}
                        className="bg-[#010521] text-white text-xs font-medium rounded-lg px-4 hover:bg-[#1A2F5E] transition-colors disabled:opacity-60 whitespace-nowrap"
                      >
                        {referralLoading ? '...' : 'Verify'}
                      </button>
                    </div>
                    {referralError && (
                      <div role="alert" className="mt-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
                        {referralError === pendingSponsorMessage && <p className="font-semibold">Sponsor activation required</p>}
                        <p className="leading-5">{referralError}</p>
                      </div>
                    )}
                  </div>

                  {/* Referrer confirmed + direction + visual tree */}
                  {referralData && (
                    <div className="flex flex-col gap-3">

                      {/* Referrer info */}
                      <div className="bg-[#F0F2F8] rounded-lg px-4 py-3 flex items-center gap-3">
                        <div className="w-9 h-9 rounded-full bg-[#C9A84C]/20 border border-[#C9A84C]/40 flex items-center justify-center flex-shrink-0">
                          <span className="text-[#C9A84C] font-bold text-sm">
                            {referralData.is_hiroma_node ? 'H' : referralData.full_name.charAt(0)}
                          </span>
                        </div>
                        <div>
                          <p className="text-xs font-semibold text-[#0D1B3E]">{referralData.full_name}</p>
                          <p className="text-xs text-gray-400">@{referralData.username} · {referralData.is_hiroma_node ? 'Top node' : `Package: ${referralData.package}`}</p>
                          {referralData.daily_cap_reached && (
                            <p className="text-xs text-[#9a6f1e] mt-0.5">⚠️ Daily cap reached — overflow to Hiroma</p>
                          )}
                        </div>
                      </div>

                      {/* Searchable slot dropdown */}
                      <div>
                        <p className="text-xs font-medium text-[#0D1B3E] mb-1.5">
                          Search available slots
                          {slotsLoading && <span className="text-gray-400 font-normal ml-1">— loading...</span>}
                          {!slotsLoading && availableSlots.length > 0 && <span className="text-gray-400 font-normal ml-1">— {availableSlots.length} found</span>}
                        </p>
                        <div className="relative slot-dropdown-container">
                          <input value={slotSearch}
                            onChange={(e) => { setSlotSearch(e.target.value); setSlotDropdownOpen(true) }}
                            onFocus={() => setSlotDropdownOpen(true)}
                            placeholder="Type name or username..."
                            className="w-full bg-[#F0F2F8] border border-[#0D1B3E]/15 rounded-lg px-3 py-2 text-sm text-[#0D1B3E] outline-none focus:border-[#C9A84C] placeholder:text-gray-400" />
                          {slotDropdownOpen && !slotsLoading && availableSlots.length > 0 && (
                            <div className="absolute top-full left-0 right-0 z-50 bg-white border border-[#0D1B3E]/15 rounded-lg shadow-lg mt-1 max-h-48 overflow-y-auto">
                              {availableSlots.filter((s) => !slotSearch.trim() || s.full_name.toLowerCase().includes(slotSearch.toLowerCase()) || s.username.toLowerCase().includes(slotSearch.toLowerCase()))
                                .map((slot) => (
                                  <div key={slot.node_id} className="px-3 py-2 border-b border-[#0D1B3E]/5 last:border-0 hover:bg-[#F0F2F8]">
                                    <p className="text-xs font-medium text-[#0D1B3E]">{slot.full_name}</p>
                                    <p className="text-[10px] text-gray-400 mb-1">@{slot.username} · {slot.package}</p>
                                    <div className="flex gap-1.5">
                                      {slot.left_open && (
                                        <button onClick={() => { setSelectedSlot({ parent_node_id: slot.node_id, position: 'left', parent_username: slot.username }); setSlotSearch(`${slot.full_name} (@${slot.username}) — Left`); setSlotDropdownOpen(false) }}
                                          className="text-[10px] bg-[#010521] text-white px-2.5 py-1 rounded-full hover:bg-[#1A2F5E]">← Left</button>
                                      )}
                                      {slot.right_open && (
                                        <button onClick={() => { setSelectedSlot({ parent_node_id: slot.node_id, position: 'right', parent_username: slot.username }); setSlotSearch(`${slot.full_name} (@${slot.username}) — Right`); setSlotDropdownOpen(false) }}
                                          className="text-[10px] bg-[#C9A84C] text-[#0D1B3E] px-2.5 py-1 rounded-full hover:bg-[#E8C96A]">Right →</button>
                                      )}
                                    </div>
                                  </div>
                                ))}
                              {availableSlots.filter((s) => !slotSearch.trim() || s.full_name.toLowerCase().includes(slotSearch.toLowerCase()) || s.username.toLowerCase().includes(slotSearch.toLowerCase())).length === 0 && (
                                <p className="text-xs text-gray-400 px-3 py-2">No matching slots found.</p>
                              )}
                            </div>
                          )}
                        </div>
                        {selectedSlot && slotSearch && (
                          <div className="bg-[#e8f7ef] border border-[#1a7a4a]/30 rounded-lg px-3 py-2 mt-2">
                            <p className="text-xs text-[#1a7a4a] font-semibold">✓ Placement: {selectedSlot.position} leg under @{selectedSlot.parent_username}</p>
                          </div>
                        )}
                      </div>

                      {/* Direction buttons */}
                      <div>
                        <p className="text-xs font-medium text-[#0D1B3E] mb-2">
                          Or choose direction manually
                        </p>
                        <div className="grid grid-cols-2 gap-2">
                          {(['left', 'right'] as const).map((dir) => {
                            const available = dir === 'left' ? referralData.left_available : referralData.right_available
                            return (
                              <button
                                key={dir}
                                onClick={() => available && selectDirection(dir)}
                                disabled={!available}
                                className={`border-2 rounded-xl p-3 text-center transition-all ${
                                  direction === dir
                                    ? 'border-[#C9A84C] bg-[#fef9ee]'
                                    : available
                                    ? 'border-[#0D1B3E]/15 hover:border-[#C9A84C]/50 cursor-pointer'
                                    : 'border-gray-200 opacity-40 cursor-not-allowed'
                                }`}
                              >
                                <p className="text-xl font-bold mb-0.5" style={{ color: direction === dir ? '#C9A84C' : available ? '#0D1B3E' : '#d1d5db' }}>
                                  {dir === 'left' ? 'L' : 'R'}
                                </p>
                                <p className={`text-xs font-semibold capitalize ${direction === dir ? 'text-[#C9A84C]' : available ? 'text-[#0D1B3E]' : 'text-gray-300'}`}>
                                  {dir} leg
                                </p>
                                <p className="text-xs mt-0.5" style={{ color: direction === dir ? '#C9A84C' : available ? '#8892a4' : '#d1d5db' }}>
                                  {!available ? 'No space' : dir === 'left' ? (referralData.left_is_direct ? 'Direct slot' : 'Has space below') : (referralData.right_is_direct ? 'Direct slot' : 'Has space below')}
                                </p>
                              </button>
                            )
                          })}
                        </div>
                      </div>

                      {/* Visual tree or direct slot indicator */}
                      {direction && (
                        <div>
                          {treeLoading ? (
                            <div className="flex items-center justify-center py-6">
                              <div className="w-5 h-5 border-2 border-[#C9A84C] border-t-transparent rounded-full animate-spin mr-2" />
                              <p className="text-xs text-gray-400">Loading tree...</p>
                            </div>
                          ) : directAvailable ? (
                            <div className="bg-[#e8f7ef] border border-[#1a7a4a]/30 rounded-lg px-4 py-3">
                              <p className="text-xs text-[#1a7a4a] font-semibold">
                                ✓ Direct {direction} slot available under @{referralData.username}
                              </p>
                              <p className="text-xs text-gray-400 mt-0.5">
                                New reseller will be placed directly on the {direction} leg — auto selected.
                              </p>
                            </div>
                          ) : treeData ? (
                            <div>
                              <p className="text-xs font-medium text-[#0D1B3E] mb-2">
                                Click an open slot (dashed box) to place the new reseller:
                              </p>
                              <div className="bg-[#F0F2F8] rounded-xl p-4 overflow-x-auto">
                                <div className="flex justify-center min-w-max">
                                  <TreeNodeCard
                                    node={treeData}
                                    onSelectSlot={setSelectedSlot}
                                    selectedSlot={selectedSlot}
                                    depth={0}
                                  />
                                </div>
                              </div>
                            </div>
                          ) : null}

                          {/* Selected slot confirmation */}
                          {selectedSlot && !directAvailable && (
                            <div className="bg-[#fef9ee] border border-[#C9A84C]/30 rounded-lg px-3 py-2.5 mt-2">
                              <p className="text-xs text-[#9a6f1e] font-medium">📍 Selected placement</p>
                              <p className="text-xs text-gray-500 mt-0.5">
                                {selectedSlot.position} leg under <strong>@{selectedSlot.parent_username}</strong>
                              </p>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  <div className="flex gap-2 mt-2">
                    <button onClick={() => { setStep(1); setReferralData(null); setDirection(null); setSelectedSlot(null) }} className="flex-1 bg-[#F0F2F8] text-[#0D1B3E] text-sm rounded-lg py-2.5 hover:bg-[#e4e7f0] transition-colors">
                      ← Back
                    </button>
                    <button
                      onClick={proceedToStep3}
                      disabled={!selectedSlot}
                      className="flex-1 bg-[#C9A84C] text-[#0D1B3E] font-semibold text-sm rounded-lg py-2.5 hover:bg-[#E8C96A] transition-colors disabled:opacity-60"
                    >
                      Continue →
                    </button>
                  </div>
                </div>
              )}

              {/* ══ STEP 3: DETAILS ══ */}
              {step === 3 && (
                <div className="flex flex-col gap-4">

                  {/* Summary */}
                  <div className="bg-[#e8f7ef] border border-[#1a7a4a]/30 rounded-lg px-4 py-3">
                    <p className="text-xs text-[#1a7a4a] font-semibold mb-1">✓ PIN & placement confirmed</p>
                    <p className="text-xs text-gray-500">PIN: <strong>{pinData?.pin_code}</strong> · Package: <strong>{pinData?.package?.name}</strong></p>
                    <p className="text-xs text-gray-500 mt-0.5">
                      Referred by: <strong>@{referralData?.username}</strong> · <strong>{selectedSlot?.position}</strong> leg under <strong>@{selectedSlot?.parent_username}</strong>
                    </p>
                  </div>

                  {/* Full name */}
                  <div>
                    <label className="block text-xs text-gray-400 mb-1">Full name <span className="text-[#C9A84C]">*</span></label>
                    <input
                      value={form.full_name}
                      onChange={(e) => setForm({ ...form, full_name: e.target.value })}
                      onBlur={(e) => checkNameCap(e.target.value)}
                      placeholder="Juan dela Cruz"
                      className="w-full bg-[#F0F2F8] border border-[#0D1B3E]/15 rounded-lg px-3 py-2 text-sm outline-none focus:border-[#C9A84C]"
                    />
                    {nameCapInfo && (
                      <p className={`text-xs mt-1 ${nameCapInfo.remaining === 0 ? 'text-red-500' : nameCapInfo.remaining <= 2 ? 'text-[#9a6f1e]' : 'text-gray-400'}`}>
                        {nameCapInfo.remaining === 0
                          ? `⛔ Max accounts (${nameCapInfo.max}) reached for this name`
                          : `${nameCapInfo.remaining} of ${nameCapInfo.max} slots remaining for this name`}
                      </p>
                    )}
                  </div>

                  {/* Username */}
                  <div>
                    <label className="block text-xs text-gray-400 mb-1">Username <span className="text-[#C9A84C]">*</span></label>
                    <input
                      value={form.username}
                      onChange={(e) => { setForm({ ...form, username: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '') }); setUsernameAvailable(null) }}
                      onBlur={(e) => checkUsername(e.target.value)}
                      placeholder="juandc"
                      className={`w-full bg-[#F0F2F8] border rounded-lg px-3 py-2 text-sm outline-none transition-colors ${
                        usernameAvailable === true ? 'border-[#1a7a4a] bg-[#f0faf5]'
                        : usernameAvailable === false ? 'border-red-400 bg-red-50'
                        : 'border-[#0D1B3E]/15 focus:border-[#C9A84C]'
                      }`}
                    />
                    {usernameAvailable === true && <p className="text-xs text-[#1a7a4a] mt-1">✓ Username is available</p>}
                    {usernameAvailable === false && <p className="text-xs text-red-500 mt-1">✕ Username is already taken</p>}
                    <p className="text-xs text-gray-400 mt-1">Letters, numbers and underscores only.</p>
                  </div>

                  {/* Mobile */}
                  <div>
                    <label className="block text-xs text-gray-400 mb-1">Mobile <span className="text-[#C9A84C]">*</span></label>
                    <input
                      value={form.mobile}
                      onChange={(e) => setForm({ ...form, mobile: e.target.value })}
                      placeholder="+63 9XX XXX XXXX"
                      className="w-full bg-[#F0F2F8] border border-[#0D1B3E]/15 rounded-lg px-3 py-2 text-sm outline-none focus:border-[#C9A84C]"
                    />
                  </div>

                  {/* Address — PSGC */}
                  <div className="space-y-3">
                    <label className="block text-xs text-gray-400">Address <span className="text-[#C9A84C]">*</span></label>

                    {/* Region */}
                    <select value={location.region_code}
                      onChange={(e) => {
                        const opt = regions.find((r) => r.code === e.target.value)
                        setLocation((l) => ({ ...l, region_code: e.target.value, region_name: opt?.name || '' }))
                      }}
                      className="w-full bg-[#F0F2F8] border border-[#0D1B3E]/15 rounded-lg px-3 py-2 text-sm text-[#0D1B3E] outline-none focus:border-[#C9A84C]">
                      <option value="">Select region...</option>
                      {regions.map((r) => <option key={r.code} value={r.code}>{r.name}</option>)}
                    </select>

                    {/* Province */}
                    <select value={location.province_code} disabled={!location.region_code || loadingProv}
                      onChange={(e) => {
                        const opt = provinces.find((p) => p.code === e.target.value)
                        setLocation((l) => ({ ...l, province_code: e.target.value, province_name: opt?.name || '' }))
                      }}
                      className="w-full bg-[#F0F2F8] border border-[#0D1B3E]/15 rounded-lg px-3 py-2 text-sm text-[#0D1B3E] outline-none focus:border-[#C9A84C] disabled:opacity-50">
                      <option value="">{loadingProv ? 'Loading...' : 'Select province...'}</option>
                      {provinces.map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}
                    </select>

                    {/* City/Municipality */}
                    <select value={location.city_muni_code} disabled={!location.province_code || loadingCity}
                      onChange={(e) => {
                        const opt = cityMunis.find((c) => c.code === e.target.value)
                        setLocation((l) => ({ ...l, city_muni_code: e.target.value, city_muni_name: opt?.name || '' }))
                      }}
                      className="w-full bg-[#F0F2F8] border border-[#0D1B3E]/15 rounded-lg px-3 py-2 text-sm text-[#0D1B3E] outline-none focus:border-[#C9A84C] disabled:opacity-50">
                      <option value="">{loadingCity ? 'Loading...' : 'Select city/municipality...'}</option>
                      {cityMunis.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
                    </select>

                    {/* Street/Barangay */}
                    <input value={location.street}
                      onChange={(e) => setLocation((l) => ({ ...l, street: e.target.value }))}
                      placeholder="Street / Barangay (optional)"
                      className="w-full bg-[#F0F2F8] border border-[#0D1B3E]/15 rounded-lg px-3 py-2 text-sm text-[#0D1B3E] outline-none focus:border-[#C9A84C]" />

                    {/* Preview */}
                    {location.city_muni_name && (
                      <div className="bg-[#e8f7ef] border border-[#1a7a4a]/30 rounded-lg px-3 py-2">
                        <p className="text-[10px] text-gray-400 mb-0.5">Address preview</p>
                        <p className="text-xs text-[#1a7a4a] font-medium">{fullAddress}</p>
                      </div>
                    )}
                  </div>

                  {/* Email */}
                  <div>
                    <label className="block text-xs text-gray-400 mb-1">Email address</label>
                    <input
                      type="email"
                      value={form.email}
                      onChange={(e) => setForm({ ...form, email: e.target.value })}
                      placeholder="Optional"
                      className="w-full bg-[#F0F2F8] border border-[#0D1B3E]/15 rounded-lg px-3 py-2 text-sm outline-none focus:border-[#C9A84C]"
                    />
                  </div>

                  {/* Password */}
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs text-gray-400 mb-1">Password <span className="text-[#C9A84C]">*</span></label>
                      <PasswordInput
                        type="password"
                        value={form.password}
                        onChange={(e) => setForm({ ...form, password: e.target.value })}
                        placeholder="Min. 6 characters"
                        className="w-full bg-[#F0F2F8] border border-[#0D1B3E]/15 rounded-lg px-3 py-2 text-sm outline-none focus:border-[#C9A84C]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-gray-400 mb-1">Confirm <span className="text-[#C9A84C]">*</span></label>
                      <PasswordInput
                        type="password"
                        value={form.confirmPassword}
                        onChange={(e) => setForm({ ...form, confirmPassword: e.target.value })}
                        placeholder="Re-enter password"
                        className={`w-full bg-[#F0F2F8] border rounded-lg px-3 py-2 text-sm outline-none transition-colors ${
                          form.confirmPassword && form.password !== form.confirmPassword
                            ? 'border-red-400' : 'border-[#0D1B3E]/15 focus:border-[#C9A84C]'
                        }`}
                      />
                      {form.confirmPassword && form.password !== form.confirmPassword && (
                        <p className="text-xs text-red-500 mt-1">Passwords do not match</p>
                      )}
                    </div>
                  </div>

                  {formError && (
                    <div className="bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                      <p className="text-red-500 text-xs">{formError}</p>
                    </div>
                  )}
                  {formSuccess && (
                    <div className="bg-[#e8f7ef] border border-[#1a7a4a]/30 rounded-lg px-4 py-3">
                      <p className="text-[#1a7a4a] text-sm font-semibold">{formSuccess}</p>
                      <p className="text-xs text-gray-400 mt-0.5">Closing form...</p>
                    </div>
                  )}

                  <div className="flex gap-2 pt-1">
                    <button onClick={() => { setStep(2); setFormError('') }} className="flex-1 bg-[#F0F2F8] text-[#0D1B3E] text-sm rounded-lg py-2.5 hover:bg-[#e4e7f0] transition-colors">← Back</button>
                    <button
                      onClick={handleRegister}
                      disabled={
                        formLoading ||
                        nameCapInfo?.remaining === 0 ||
                        usernameAvailable === false ||
                        (form.confirmPassword.length > 0 && form.password !== form.confirmPassword)
                      }
                      className="flex-1 bg-[#C9A84C] text-[#0D1B3E] font-semibold text-sm rounded-lg py-2.5 hover:bg-[#E8C96A] transition-colors disabled:opacity-60"
                    >
                      {formLoading ? 'Registering...' : 'Register reseller ✓'}
                    </button>
                  </div>

                </div>
              )}

            </div>
          </div>
        </div>
      )}

    </div>
  )
}
