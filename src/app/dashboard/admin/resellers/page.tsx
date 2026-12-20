'use client'

import { useState, useEffect, useCallback } from 'react'
import Approval from '../MembershipApproval'
import Pagination, { PaginationMeta } from "@/app/components/ui/Pagination"

// ============================================================
// TYPES
// ============================================================

interface Reseller {
  approval?: {member_id:string;bottles:number;stamp:string;sponsor:string|null}
  id: string
  full_name: string
  first_name: string | null
  middle_name: string | null
  last_name: string | null
  name_suffix: string | null
  username: string
  email: string | null
  mobile: string
  address: string | null
  status: string
  created_at: string
  reseller_profile: {
    total_points:         number
    daily_referral_count: number
    daily_pairs_count:    number
    package:   { name: string; price: number } | null
    city_dist: {
      full_name: string
      username:  string
      distributor_profile: { coverage_area: string } | null
    } | null
  } | null
  wallet: { balance: number } | null
}

interface Stats {
  total: number
  active: number
  inactive: number
}

type ResellerSort = 'latest' | 'oldest' | 'name_asc' | 'name_desc'

// ============================================================
// PAGE
// ============================================================

export default function ResellersPage() {
  const [returning,setReturning]=useState<Reseller|null>(null)
  const [notice,setNotice]=useState('')
  const [resellers, setResellers] = useState<Reseller[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState<ResellerSort>('latest')
  const [pageSize, setPageSize] = useState(15)
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all')
  const [selected, setSelected]   = useState<Reseller | null>(null)
  const [statusError, setStatusError] = useState('')
  const [showEdit, setShowEdit]     = useState(false)
  const [showResetConfirmation, setShowResetConfirmation] = useState(false)
  const [resetLoading, setResetLoading] = useState(false)
  const [resetError, setResetError] = useState('')
  const [resetSuccess, setResetSuccess] = useState('')
  const [editForm, setEditForm]     = useState({ full_name: '', username: '', mobile: '', address: '', email: '', security_pin: '' })
  const [resetSecurityPin, setResetSecurityPin] = useState('')
  const [editLoading, setEditLoading] = useState(false)
  const [editError, setEditError]   = useState('')
  const [editSuccess, setEditSuccess] = useState('')
  const [page, setPage] = useState(1)
  const [meta, setMeta] = useState<PaginationMeta>({ total: 0, page: 1, pageSize: 15, totalPages: 1 })
  const [stats, setStats] = useState<Stats>({ total: 0, active: 0, inactive: 0 })
  const [searchInput, setSearchInput] = useState('')

  // Debounce search
  useEffect(() => {
    const t = setTimeout(() => {
      setPage(1)
      setSearch(searchInput.trim())
    }, 400)
    return () => clearTimeout(t)
  }, [searchInput])

  const fetchResellers = useCallback((signal?: AbortSignal) => {
    setLoading(true)
    const params = new URLSearchParams({
      page: String(page), pageSize: String(pageSize), sort,
      ...(statusFilter !== 'all' && { status: statusFilter }),
      ...(search && { search }),
    })
    fetch(`/api/admin/resellers?${params}`, { signal })
      .then(async (r) => {
        const data = await r.json()
        if (!r.ok) throw new Error(data.error || 'Unable to load resellers.')
        return data
      })
      .then((data) => {
        setResellers(data.resellers || [])
        if (data.meta)  setMeta(data.meta)
        if (data.stats) setStats(data.stats)
      })
      .catch((error) => {
        if (error instanceof DOMException && error.name === 'AbortError') return
        setResellers([])
      })
      .finally(() => {
        if (!signal?.aborted) setLoading(false)
      })
  }, [page, pageSize, sort, statusFilter, search])

  useEffect(() => {
    const controller = new AbortController()
    fetchResellers(controller.signal)
    return () => controller.abort()
  }, [fetchResellers])

  const filtered = resellers

  const handleStatusChange = async (userId: string, newStatus: string) => {
    if (newStatus === 'suspended' && !window.confirm('Permanently suspend this reseller and retain their pending Product Matching Rewards?')) return
    setStatusError('')
    try {
      const response = await fetch(`/api/admin/resellers/${userId}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: newStatus }),
      })
      if (!response.ok) {
        const result = await response.json().catch(() => null)
        setStatusError(result?.error || 'Unable to change reseller status.')
        return
      }
      fetchResellers()
      setSelected(null)
    } catch {
      setStatusError('Unable to change reseller status.')
    }
  }

  const openEdit = (r: Reseller) => {
    setEditForm({
      full_name: r.full_name,
      username:  r.username,
      mobile:    r.mobile  || '',
      address:   r.address || '',
      email:     r.email   || '',
      security_pin: '',
    })
    setEditError('')
    setEditSuccess('')
    setShowResetConfirmation(false)
    setResetError('')
    setResetSuccess('')
    setResetSecurityPin('')
    setShowEdit(true)
  }

  const handleEditSubmit = async () => {
    if (!selected) return
    if (!editForm.full_name.trim()) { setEditError('Full name is required.'); return }
    console.log('[EDIT] Sending:', { id: selected.id, username: editForm.username, selectedUsername: selected.username })
    setEditLoading(true); setEditError(''); setEditSuccess('')
    const res = await fetch(`/api/admin/resellers/${selected.id}`, {
      method:  'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(editForm), // includes full_name, username, email, mobile, address
    })
    const data = await res.json()
    setEditLoading(false)
    if (res.ok) {
      setEditSuccess('Reseller updated successfully.')
      fetchResellers()
      setTimeout(() => setShowEdit(false), 1500)
    } else {
      setEditError(data.error || 'Failed to update.')
    }
  }

  const handlePasswordResetEmail = async () => {
    if (!selected) return
    setResetLoading(true); setResetError(''); setResetSuccess('')
    const controller = new AbortController()
    const timeout = window.setTimeout(() => controller.abort(), 30000)
    try {
      const response = await fetch(`/api/admin/resellers/${selected.id}/password-reset`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ security_pin: resetSecurityPin }),
        signal: controller.signal,
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        setResetError(data.error || 'Unable to send the reset email. Please try again.')
        return
      }
      setResetSuccess(data.message)
    } catch (error) {
      setResetError(error instanceof DOMException && error.name === 'AbortError'
        ? 'Email sending took too long. Please check the server connection and try again.'
        : 'Unable to contact the email service. Please try again.')
    } finally {
      window.clearTimeout(timeout)
      setResetLoading(false)
    }
  }


  return (
    <div className="max-w-7xl mx-auto">

      {returning?.approval&&<Approval member={{...returning,...returning.approval}} stamp={returning.approval.stamp}
        close={()=>setReturning(null)} done={()=>{
          setNotice('@'+returning.username+' is back in Loyalty Members.')
          setReturning(null)
          if(page>1&&resellers.length===1)setPage(page-1)
          else fetchResellers()
        }}/>}
      {notice&&<p role="status" className="mb-4 rounded-xl bg-emerald-100 p-4 text-emerald-950">{notice} <a className="underline" href="/dashboard/admin/loyalty-members">View Loyalty Members</a></p>}
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-xl font-semibold text-[#0D1B3E]">Resellers</h1>
          <p className="text-sm text-gray-400 mt-0.5">
            Manage reseller accounts, including approved member upgrades
          </p>
        </div>
        <div className="max-w-xs rounded-lg border border-[#C9A84C]/30 bg-[#C9A84C]/10 px-4 py-2 text-right">
          <p className="text-xs font-semibold text-[#0D1B3E]">Registration handled by outlets</p>
          <p className="mt-0.5 text-[10px] leading-4 text-gray-500">Use an authorized City Distributor or Hiroma Branch account.</p>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
        {[
          { label: 'Total Resellers', value: stats.total,     accent: '#0D1B3E' },
          { label: 'Active',           value: stats.active,    accent: '#1a7a4a' },
          { label: 'Inactive',         value: stats.inactive,  accent: '#9a6f1e' },
        ].map((s) => (
          <div
            key={s.label}
            className="group relative overflow-hidden rounded-xl border p-5 transition-all duration-300 hover:-translate-y-0.5 hover:shadow-lg"
            style={{
              background: `linear-gradient(145deg, rgba(255,255,255,0.15), rgba(0,0,0,0.14)), ${s.accent}`,
              borderColor: 'rgba(255,255,255,0.3)',
              boxShadow: `0 9px 24px ${s.accent}38`,
            }}
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -right-7 -top-9 h-24 w-24 rounded-full bg-white opacity-20 blur-2xl transition-transform group-hover:scale-125"
            />
            <p className="relative mb-2 text-xs font-bold uppercase tracking-wide text-white/80">
              {s.label}
            </p>
            <p className="relative text-2xl font-extrabold tracking-tight text-white">
              {s.value}
            </p>
          </div>
        ))}
      </div>

      {/* Table */}
      <div className="bg-white rounded-xl border border-[#0D1B3E]/8 overflow-hidden">

        {/* Search & Filter */}
        <div className="flex flex-wrap items-center gap-3 px-4 py-3 border-b border-[#0D1B3E]/8">
          <input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search by name, username or mobile..."
            className="min-w-64 flex-1 bg-[#F0F2F8] border border-[#0D1B3E]/15 rounded-lg px-3 py-2 text-sm text-[#0D1B3E] outline-none focus:border-[#C9A84C] transition-colors placeholder:text-gray-400"
          />
          <label className="flex items-center gap-2 text-xs text-gray-500">
            Sort
            <select value={sort} onChange={(e) => { setPage(1); setSort(e.target.value as ResellerSort) }} className="rounded-lg border border-[#0D1B3E]/15 bg-[#F0F2F8] px-3 py-2 text-xs text-[#0D1B3E] outline-none focus:border-[#C9A84C]">
              <option value="latest">Latest registered</option>
              <option value="oldest">Oldest registered</option>
              <option value="name_asc">Last name A–Z</option>
              <option value="name_desc">Last name Z–A</option>
            </select>
          </label>
          <label className="flex items-center gap-2 text-xs text-gray-500">
            Rows
            <select value={pageSize} onChange={(e) => { setPage(1); setPageSize(Number(e.target.value)) }} className="rounded-lg border border-[#0D1B3E]/15 bg-[#F0F2F8] px-2 py-2 text-xs text-[#0D1B3E] outline-none focus:border-[#C9A84C]">
              <option value={15}>15</option>
              <option value={30}>30</option>
              <option value={50}>50</option>
            </select>
          </label>
          <div className="flex gap-1">
            {(['all', 'active', 'inactive'] as const).map((f) => (
              <button
                key={f}
                onClick={() => { setPage(1); setStatusFilter(f) }}
                className={`text-xs px-3 py-1.5 rounded-lg capitalize transition-colors ${
                  statusFilter === f
                    ? 'bg-[#010521] text-white'
                    : 'bg-[#F0F2F8] text-gray-400 hover:text-[#0D1B3E]'
                }`}
              >
                {f}
              </button>
            ))}
          </div>
        </div>

        {/* Table Header */}
        <div className="grid px-4 py-2 bg-[#F0F2F8]" style={{ gridTemplateColumns: '2fr 1fr 1fr 1fr 1.5fr 1fr 80px' }}>
          {['Reseller', 'Package', 'Points', 'Wallet', 'Registered By', 'Status', 'Action'].map((h) => (
            <p key={h} className="text-xs text-gray-400 uppercase tracking-wide font-medium">
              {h}
            </p>
          ))}
        </div>

        {/* Rows */}
        {loading ? (
          <div className="px-4 py-12 text-center">
            <div className="w-6 h-6 border-2 border-[#C9A84C] border-t-transparent rounded-full animate-spin mx-auto mb-2" />
            <p className="text-gray-400 text-sm">Loading...</p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-4 py-12 text-center text-gray-400 text-sm">
            No resellers found
          </div>
        ) : (
          filtered.map((r) => (
            <div
              key={r.id}
              className="grid px-4 py-3 border-b border-[#0D1B3E]/5 hover:bg-[#F0F2F8]/50 transition-colors items-center" style={{ gridTemplateColumns: '2fr 1fr 1fr 1fr 1.5fr 1fr 80px' }}
            >
              {/* Reseller */}
              <div>
                <p className="text-xs font-medium text-[#0D1B3E]">{r.full_name}</p>
                <p className="text-xs text-gray-400">@{r.username}</p>
                {r.approval&&<button type="button" className="my-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-950"
                  onClick={()=>setReturning(r)}>Return to Loyalty Member</button>}
                <p className="text-xs text-gray-400">{r.address || '—'}</p>
              </div>

              {/* Package */}
              <span>
                <span className="text-xs bg-[#fef6e4] text-[#9a6f1e] px-2 py-0.5 rounded-full">
                  {r.reseller_profile?.package?.name || '—'}
                </span>
              </span>

              {/* Points */}
              <p className="text-xs font-medium text-[#C9A84C]">
                {r.reseller_profile?.total_points || 0} pts
              </p>

              {/* Wallet */}
              <p className="text-xs font-medium text-[#0D1B3E]">
                ₱{Number(r.wallet?.balance || 0).toLocaleString()}
              </p>

              {/* Registered By */}
              <div>
                <p className="text-xs font-medium text-[#0D1B3E]">{r.reseller_profile?.city_dist?.full_name || '—'}</p>
                <p className="text-[10px] text-gray-400">{r.reseller_profile?.city_dist?.distributor_profile?.coverage_area || '—'}</p>
                <p className="text-[10px] text-gray-300">{new Date(r.created_at).toLocaleString('en-PH', { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</p>
              </div>

              {/* Status */}
              <span>
                <span className={`text-xs px-2 py-0.5 rounded-full ${
                  r.status === 'active'
                    ? 'bg-[#e8f7ef] text-[#1a7a4a]'
                    : r.status === 'inactive'
                    ? 'bg-[#fef9ee] text-[#9a6f1e]'
                    : 'bg-[#F0F2F8] text-gray-400'
                }`}>
                  {r.status}
                </span>
              </span>

              {/* Action */}
              <button
                onClick={() => { setStatusError(''); setSelected(r) }}
                className="text-xs text-[#C9A84C] hover:underline font-medium text-left"
              >
                View
              </button>
            </div>
          ))
        )}
        <Pagination meta={meta} onPageChange={setPage} />
      </div>

      {/* Detail Modal */}
      {selected && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center px-4">
          <div className="bg-white rounded-2xl w-full max-w-md shadow-2xl overflow-hidden">

            {/* Modal Header */}
            <div className="bg-[#010521] px-6 py-4 flex items-center justify-between">
              <h2 className="text-white font-semibold text-sm">Reseller details</h2>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => openEdit(selected)}
                  className="text-[#C9A84C] hover:text-white text-xs font-medium px-2 py-1 rounded border border-[#C9A84C]/40 hover:border-white/30 transition-colors"
                >
                  ✏ Edit
                </button>
                <button
                  onClick={() => setSelected(null)}
                  className="text-white/50 hover:text-white text-lg cursor-pointer"
                >
                  ✕
                </button>
              </div>
            </div>

            <div className="p-6">
              {/* Info */}
              <div className="flex items-center gap-3 mb-5">
                <div className="w-12 h-12 rounded-full bg-[#C9A84C]/20 border border-[#C9A84C]/40 flex items-center justify-center">
                  <span className="text-[#C9A84C] font-bold text-lg">
                    {selected.full_name.charAt(0)}
                  </span>
                </div>
                <div>
                  <p className="text-[#0D1B3E] font-semibold">{selected.full_name}</p>
                  <p className="text-gray-400 text-xs">@{selected.username}</p>
                </div>
              </div>

              <div className="flex flex-col gap-2 mb-5">
                {[
                  { label: 'Mobile', value: selected.mobile },
                  { label: 'Address', value: selected.address || '—' },
                  { label: 'Package', value: selected.reseller_profile?.package?.name || '—' },
                  { label: 'Total points', value: `${selected.reseller_profile?.total_points || 0} pts` },
                  { label: 'Wallet balance', value: `₱${Number(selected.wallet?.balance || 0).toLocaleString()}` },
                  { label: 'Daily referrals', value: `${selected.reseller_profile?.daily_referral_count || 0} / 10` },
                  { label: 'Daily pairs', value: `${selected.reseller_profile?.daily_pairs_count || 0} / 12` },
                  { label: 'Registered', value: new Date(selected.created_at).toLocaleDateString('en-PH') },
                ].map((item) => (
                  <div key={item.label} className="flex justify-between py-1.5 border-b border-[#0D1B3E]/5">
                    <span className="text-xs text-gray-400">{item.label}</span>
                    <span className="text-xs font-medium text-[#0D1B3E]">{item.value}</span>
                  </div>
                ))}
              </div>

              {/* Status Actions */}
              <p className="text-xs text-gray-400 mb-2 uppercase tracking-wide">Change status</p>
              {selected.status === 'suspended' && <p className="text-xs text-gray-600">Permanently suspended</p>}
              {statusError && <p role="alert" className="mb-2 text-xs text-red-700">{statusError}</p>}
              <div className="flex gap-2">
                {selected.status === 'inactive' && (
                  <button
                    onClick={() => handleStatusChange(selected.id, 'active')}
                    className="flex-1 bg-[#e8f7ef] text-[#1a7a4a] text-xs font-semibold rounded-lg py-2.5 hover:bg-[#d0f0e0] transition-colors"
                  >
                    ✓ Activate
                  </button>
                )}
                {selected.status === 'active' && (
                  <button
                    onClick={() => handleStatusChange(selected.id, 'inactive')}
                    className="flex-1 bg-[#fdecea] text-[#a03030] text-xs font-semibold rounded-lg py-2.5 hover:bg-[#fbd5d5] transition-colors"
                  >
                    ✕ Deactivate
                  </button>
                )}
                {selected.status !== 'suspended' && (
                  <button
                    onClick={() => handleStatusChange(selected.id, 'suspended')}
                    className="flex-1 rounded-lg bg-[#fdecea] py-2.5 text-xs font-semibold text-[#a03030] hover:bg-[#fbd5d5]"
                  >
                    Suspend permanently
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Edit Reseller Modal */}
      {showEdit && selected && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-md">
            <div className="px-5 py-4 border-b border-[#0D1B3E]/8 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-[#0D1B3E]">Edit Reseller</h2>
                <p className="text-xs text-gray-400 mt-0.5">@{selected.username}</p>
              </div>
              <button onClick={() => setShowEdit(false)} className="text-gray-400 hover:text-[#0D1B3E] text-lg">✕</button>
            </div>
            <div className="p-5 space-y-4">
              <div>
                <label className="block text-xs text-gray-400 mb-1">Full Name <span className="text-[#C9A84C]">*</span></label>
                <input
                  value={editForm.full_name}
                  onChange={(e) => setEditForm({ ...editForm, full_name: e.target.value })}
                  className="w-full bg-[#F0F2F8] border border-[#0D1B3E]/15 rounded-lg px-3 py-2 text-sm text-[#0D1B3E] outline-none focus:border-[#C9A84C]"
                />
              </div>
              <div>
                <label className="block text-xs text-gray-400 mb-1">Username <span className="text-[#C9A84C]">*</span></label>
                <input
                  value={editForm.username}
                  onChange={(e) => setEditForm({ ...editForm, username: e.target.value.toLowerCase().replace(/[^a-z0-9]/g, '') })}
                  className="w-full bg-[#F0F2F8] border border-[#0D1B3E]/15 rounded-lg px-3 py-2 text-sm text-[#0D1B3E] outline-none focus:border-[#C9A84C]"
                />
              </div>
              <div>
                <label className="block text-xs text-gray-400 mb-1">Email</label>
                <input
                  type="email"
                  value={editForm.email}
                  onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                  className="w-full bg-[#F0F2F8] border border-[#0D1B3E]/15 rounded-lg px-3 py-2 text-sm text-[#0D1B3E] outline-none focus:border-[#C9A84C]"
                />
              </div>
              <div>
                <label className="block text-xs text-gray-400 mb-1">Mobile</label>
                <input
                  value={editForm.mobile}
                  onChange={(e) => setEditForm({ ...editForm, mobile: e.target.value })}
                  className="w-full bg-[#F0F2F8] border border-[#0D1B3E]/15 rounded-lg px-3 py-2 text-sm text-[#0D1B3E] outline-none focus:border-[#C9A84C]"
                />
              </div>
              <div>
                <label className="block text-xs text-gray-400 mb-1">Address</label>
                <input
                  value={editForm.address}
                  onChange={(e) => setEditForm({ ...editForm, address: e.target.value })}
                  className="w-full bg-[#F0F2F8] border border-[#0D1B3E]/15 rounded-lg px-3 py-2 text-sm text-[#0D1B3E] outline-none focus:border-[#C9A84C]"
                />
              </div>
              <div>
                <label className="block text-xs text-gray-400 mb-1">Admin Security PIN for username, email, or mobile changes</label>
                <input
                  type="password"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={editForm.security_pin}
                  onChange={(e) => setEditForm({ ...editForm, security_pin: e.target.value.replace(/\D/g, '').slice(0, 6) })}
                  placeholder="6-digit Security PIN"
                  className="w-full bg-[#F0F2F8] border border-[#0D1B3E]/15 rounded-lg px-3 py-2 text-sm text-[#0D1B3E] outline-none focus:border-[#C9A84C]"
                />
                <div className="mt-3 rounded-lg border border-[#C9A84C]/25 bg-[#fef9ee] p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold text-[#0D1B3E]">Password reset by email</p>
                      <p className="mt-0.5 text-[10px] text-gray-500">A reset link will be sent to this reseller&apos;s registered email.</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => { setResetError(''); setResetSuccess(''); setShowResetConfirmation(true) }}
                      className="rounded-lg border border-[#C9A84C]/45 bg-white px-3 py-1.5 text-xs font-semibold text-[#9a6f1e] hover:border-[#C9A84C] hover:bg-[#fffdf7] transition-colors"
                    >
                      Reset Password via Email
                    </button>
                  </div>
                </div>
              </div>
              {editError   && <p className="text-xs text-[#a03030]">{editError}</p>}
              {editSuccess && <p className="text-xs text-[#1a7a4a] bg-[#e8f7ef] px-3 py-2 rounded-lg">{editSuccess}</p>}
              <div className="flex gap-2 pt-2">
                <button onClick={() => setShowEdit(false)}
                  className="flex-1 bg-[#F0F2F8] text-[#0D1B3E] text-sm rounded-lg py-2.5 hover:bg-[#e4e7f0] transition-colors">
                  Cancel
                </button>
                <button onClick={handleEditSubmit} disabled={editLoading}
                  className="flex-1 bg-[#C9A84C] text-white text-sm rounded-lg py-2.5 hover:bg-[#b8963e] transition-colors disabled:opacity-50 font-medium">
                  {editLoading ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Static password-reset confirmation — no reset email is sent yet. */}
      {showResetConfirmation && selected && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/55 p-4" role="dialog" aria-modal="true" aria-labelledby="reset-password-title">
          <div className="w-full max-w-sm rounded-2xl bg-white shadow-2xl">
            <div className="flex items-start justify-between border-b border-[#0D1B3E]/8 px-5 py-4">
              <div>
                <h2 id="reset-password-title" className="text-sm font-semibold text-[#0D1B3E]">Confirm password reset</h2>
                <p className="mt-0.5 text-xs text-gray-400">Confirm the registered email before proceeding.</p>
              </div>
              <button type="button" onClick={() => setShowResetConfirmation(false)} className="text-lg leading-none text-gray-400 hover:text-[#0D1B3E]" aria-label="Close confirmation">✕</button>
            </div>
            <div className="space-y-4 p-5">
              <div className="rounded-xl border border-[#C9A84C]/25 bg-[#fef9ee] p-4">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-[#9a6f1e]">Reseller account</p>
                <p className="mt-1 text-sm font-semibold text-[#0D1B3E]">{selected.full_name}</p>
                <p className="mt-0.5 text-xs text-gray-500">@{selected.username}</p>
                <div className="mt-3 border-t border-[#C9A84C]/20 pt-3">
                  <p className="text-[10px] font-medium text-gray-400">Registered email</p>
                  <p className="mt-0.5 break-all text-sm font-medium text-[#0D1B3E]">{selected.email || 'No registered email'}</p>
                </div>
              </div>
              <p className="text-xs leading-5 text-gray-500">A secure, single-use reset link will be sent to the registered email. The link expires after 30 minutes.</p>
              <div>
                <label className="mb-1 block text-xs text-gray-500">Admin Security PIN</label>
                <input type="password" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={resetSecurityPin} onChange={(event) => setResetSecurityPin(event.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="6-digit Security PIN" className="w-full rounded-lg border border-[#0D1B3E]/15 bg-[#F0F2F8] px-3 py-2 text-sm outline-none focus:border-[#C9A84C]" />
              </div>
              {resetError && <p className="rounded-lg bg-[#fdecea] px-3 py-2 text-xs text-[#a03030]">{resetError}</p>}
              {resetSuccess && <p className="rounded-lg bg-[#e8f7ef] px-3 py-2 text-xs text-[#1a7a4a]">{resetSuccess}</p>}
              <div className="flex gap-2 pt-1">
                <button type="button" onClick={() => setShowResetConfirmation(false)} className="flex-1 rounded-lg bg-[#F0F2F8] py-2.5 text-sm text-[#0D1B3E] hover:bg-[#e4e7f0] transition-colors">No, go back</button>
                <button type="button" disabled={resetLoading || Boolean(resetSuccess) || !selected.email || resetSecurityPin.length !== 6} onClick={handlePasswordResetEmail} className="flex-1 rounded-lg bg-[#C9A84C] py-2.5 text-sm font-medium text-white hover:bg-[#b8963e] transition-colors disabled:opacity-50">{resetLoading ? 'Sending...' : resetSuccess ? 'Email Sent' : 'Proceed Reset'}</button>
              </div>
            </div>
          </div>
        </div>
      )}

    </div>
  )
}
