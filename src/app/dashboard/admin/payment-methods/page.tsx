'use client'

import { useState, useEffect, useCallback, useRef } from 'react'

interface PaymentMethod {
  id:             string
  type:           string
  account_name:   string
  account_number: string
  bank_name:      string | null
  status:         string
  created_at:     string
  user:           { full_name: string; username: string; role: string }
}

const TYPE_LABEL: Record<string, string> = {
  gcash:         'GCash',
  bank_transfer: 'Bank Transfer',
}

const STATUS_COLOR: Record<string, string> = {
  pending:  'bg-[#fef9ee] text-[#9a6f1e]',
  approved: 'bg-[#e8f7ef] text-[#1a7a4a]',
  rejected: 'bg-[#fdecea] text-[#a03030]',
}

const TYPE_ICON: Record<string, string> = {
  gcash:         '📱',
  bank_transfer: '🏦',
}

export default function AdminPaymentMethodsPage() {
  const [tab, setTab]           = useState<'own' | 'approvals' | 'resellers' | 'loyalty'>('own')
  const [rows, setMethods]   = useState<PaymentMethod[]>([])
  const [loading, setLoading]   = useState(true)
  const [statusFilter, setStatusFilter] = useState('all')
  const [acting, setActing]     = useState<string | null>(null)
  const [deleting, setDeleting] = useState<string | null>(null)
  const [payoutMode, setPayoutMode] = useState<'cash' | 'check' | 'account'>('cash')
  const [savingMode, setSavingMode] = useState(false)

  // Add method form
  const [showForm, setShowForm]     = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError]   = useState('')
  const [form, setForm] = useState({
    type:           'gcash',
    account_name:   '',
    account_number: '',
    bank_name:      '',
  })

  const [counts,setCounts]=useState({approvals:0,resellers:0,loyalty:0})
  const [review,setReview]=useState<PaymentMethod|null>(null)
  const [error,setError]=useState('')
  const [reviewError,setReviewError]=useState('')
  const current=useRef<AbortController|null>(null)
  const fetchMethods = useCallback(async () => {
    current.current?.abort()
    const controller=current.current=new AbortController()
    try {
      const res=await fetch('/api/payment-methods?review='+tab,{cache:'no-store',signal:controller.signal})
      if(!res.ok)throw new Error()
      const data=await res.json()
      if(controller.signal.aborted)return
      setMethods(data.methods)
      setCounts(data.counts)
      setError('')
    } catch {
      if(!controller.signal.aborted)setError('Unable to refresh accounts. Please try again.')
    } finally {
      if(!controller.signal.aborted)setLoading(false)
    }
  },[tab])
  useEffect(()=>{
    void fetchMethods()
    const timer=setInterval(fetchMethods,30000)
    return ()=>{clearInterval(timer);current.current?.abort()}
  },[fetchMethods])
  const methods=statusFilter==='all'?rows:rows.filter(m=>m.status===statusFilter)
  useEffect(() => {
    fetch('/api/reseller/payment-policy').then((r) => r.json()).then((d) => {
      if (d.mode) setPayoutMode(d.mode)
    })
  }, [])

  const savePayoutMode = async (mode: 'cash' | 'check' | 'account') => {
    setSavingMode(true)
    const res = await fetch('/api/reseller/payment-policy', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode }),
    })
    setSavingMode(false)
    if (res.ok) setPayoutMode(mode)
  }

  const handleAction = async (id: string, status: 'approved' | 'rejected') => {
    const target=review??rows.find(m=>m.id===id)
    if(!target || target.id!==id || acting)return
    setActing(id)
    setReviewError('')
    try {
      const res=await fetch('/api/payment-methods', {
        method:'PATCH',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({id,status,previousStatus:target.status}),
      })
      if(!res.ok)throw new Error()
      setReview(null)
      window.dispatchEvent(new Event('payment-reviewed'))
      await fetchMethods()
    } catch {
      const message='Could not confirm this change. Refresh the list and check the account status.'
      if(review)setReviewError(message)
      else setError(message)
    } finally {setActing(null)}
  }

  const handleDelete = async (id: string) => {
    setDeleting(id)
    await fetch('/api/payment-methods', {
      method:  'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ id }),
    })
    setDeleting(null)
    fetchMethods()
  }

  const handleSubmit = async () => {
    if (!form.account_name || !form.account_number) {
      setFormError('Please fill in all required fields.'); return
    }
    if (form.type === 'bank_transfer' && !form.bank_name) {
      setFormError('Bank name is required for bank transfer.'); return
    }
    setSubmitting(true); setFormError('')
    const res = await fetch('/api/payment-methods', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify(form),
    })
    const data = await res.json()
    setSubmitting(false)
    if (res.ok) {
      setForm({ type: 'gcash', account_name: '', account_number: '', bank_name: '' })
      setShowForm(false)
      fetchMethods()
    } else {
      setFormError(data.error || 'Something went wrong.')
    }
  }

  const pending  = rows.filter((m) => m.status === 'pending').length
  const approved = rows.filter((m) => m.status === 'approved').length
  const rejected = rows.filter((m) => m.status === 'rejected').length

  return (
    <div className="max-w-4xl mx-auto">

      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-xl font-semibold text-[#0D1B3E]">Payment Methods</h1>
          <p className="text-sm text-gray-400 mt-0.5">Manage payment details and review distributor, reseller and loyalty member payout accounts</p>
        </div>
        {tab === 'own' && (
          <button onClick={() => { setShowForm(true); setFormError('') }}
            className="bg-[#C9A84C] text-white text-sm px-4 py-2 rounded-lg hover:bg-[#b8963e] transition-colors font-medium">
            + Add Method
          </button>
        )}
      </div>

      {error && <p role="alert" className="mb-3 text-rose-700">{error} <button className="underline" onClick={fetchMethods}>Refresh</button></p>}
      {review && (
        <dialog ref={node=>{if(node&&!node.open)node.showModal()}}
          aria-labelledby="account-title" onCancel={event=>{event.preventDefault();if(!acting)setReview(null)}}
          className="m-auto w-[min(94vw,460px)] rounded-3xl bg-white text-[#0D1B3E] shadow-2xl backdrop:bg-slate-950/60">
          <header className="bg-[#0D1B3E] p-6 text-white">
            <p className="text-xs font-bold uppercase tracking-widest text-amber-300">Payout account review</p>
            <h2 id="account-title" className="mt-2 text-xl font-bold">{review.user.full_name}</h2>
            <p className="text-sm">@{review.user.username}</p>
          </header>
          <div className="space-y-4 p-6">
            <dl className="space-y-3 rounded-2xl bg-slate-50 p-4">
              {[['Method',TYPE_LABEL[review.type]||review.type],['Bank',review.bank_name],['Account holder',review.account_name],['Account number',review.account_number],['Status',review.status]].map(([label,value])=>value&&(
                <div key={label}><dt className="text-xs text-slate-500">{label}</dt><dd className="break-all font-semibold tabular-nums">{value}</dd></div>
              ))}
            </dl>
            <p className="text-sm">Confirm the account holder and number. Approval allows this account to be used for payouts. It does not send money.</p>
            {reviewError && <p role="alert" className="text-sm text-rose-700">{reviewError}</p>}
            <div className="flex justify-end gap-3">
              <button disabled={!!acting} onClick={()=>setReview(null)} className="rounded-xl border px-4 py-3">Close</button>
              {review.status!=='approved' && <button disabled={!!acting} onClick={()=>handleAction(review.id,'approved')} className="rounded-xl bg-emerald-700 px-4 py-3 font-semibold text-white disabled:opacity-50">{acting?'Saving...':'Confirm approval'}</button>}
            </div>
          </div>
        </dialog>
      )}
      {/* Tabs */}
      <div className="flex flex-wrap gap-1 mb-6 bg-white rounded-xl border border-[#0D1B3E]/8 p-1 w-fit">
        {([
          { key: 'own',       label: '💳 My Payment Methods' },
          { key: 'approvals', label: '✅ Distributor Approvals' },
          { key: 'resellers', label: '👥 Reseller Approvals' },
          { key: 'loyalty', label: 'Loyalty Members' },
        ] as const).map((t) => (
          <button key={t.key} onClick={() => { if(tab!==t.key){setLoading(true);setMethods([])} setTab(t.key); setStatusFilter('all') }}
            className={`px-4 py-2 rounded-lg text-sm transition-colors ${tab === t.key ? 'bg-[#010521] text-white' : 'text-gray-400 hover:text-[#0D1B3E]'}`}>
            {t.label}
            {t.key !== 'own' && counts[t.key] > 0 && (
              <span className="ml-1.5 bg-rose-600 text-white text-xs px-2 py-0.5 rounded-full">{counts[t.key]}</span>
            )}
          </button>
        ))}
      </div>

      {/* ── OWN METHODS TAB ── */}
      {tab === 'own' && (
        <>
          {loading ? (
            <div className="py-12 text-center">
              <div className="w-6 h-6 border-2 border-[#C9A84C] border-t-transparent rounded-full animate-spin mx-auto" />
            </div>
          ) : methods.length === 0 ? (
            <div className="bg-white rounded-xl border border-[#0D1B3E]/8 p-12 text-center">
              <p className="text-2xl mb-2">💳</p>
              <p className="text-sm font-medium text-[#0D1B3E]">No payment methods yet</p>
              <p className="text-xs text-gray-400 mt-1">Add your GCash or bank details so distributors can pay you</p>
              <button onClick={() => setShowForm(true)}
                className="mt-4 bg-[#C9A84C] text-white text-sm px-4 py-2 rounded-lg hover:bg-[#b8963e] transition-colors">
                + Add Method
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {methods.map((m) => (
                <div key={m.id} className="bg-white rounded-xl border border-[#0D1B3E]/8 p-4">
                  <div className="flex items-start justify-between">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-[#F0F2F8] flex items-center justify-center text-lg flex-shrink-0">
                        {TYPE_ICON[m.type]}
                      </div>
                      <div>
                        <div className="flex items-center gap-2 mb-0.5">
                          <p className="text-sm font-semibold text-[#0D1B3E]">{TYPE_LABEL[m.type]}</p>
                          <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium capitalize ${STATUS_COLOR[m.status]}`}>
                            {m.status}
                          </span>
                        </div>
                        <p className="text-xs text-gray-500">{m.account_name}</p>
                        <p className="text-xs font-mono text-[#0D1B3E] mt-0.5">{m.account_number}</p>
                        {m.bank_name && <p className="text-xs text-gray-400 mt-0.5">{m.bank_name}</p>}
                      </div>
                    </div>
                    <button onClick={() => handleDelete(m.id)} disabled={deleting === m.id}
                      className="text-[10px] text-[#a03030] hover:underline disabled:opacity-50">
                      {deleting === m.id ? 'Removing...' : 'Remove'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {/* ── APPROVALS TAB ── */}
      {tab !== 'own' && (
        <>
          {tab === 'resellers' && (
            <div className="bg-white rounded-xl border border-[#0D1B3E]/8 p-4 mb-4">
              <p className="text-sm font-semibold text-[#0D1B3E]">Reseller payout method</p>
              <p className="text-xs text-gray-400 mt-1 mb-3">
                Cash or Check disables account submission. Reseller Account lets resellers submit GCash or bank details for approval.
              </p>
              <div className="flex flex-wrap gap-2">
                {([
                  ['cash', 'Cash'],
                  ['check', 'Check'],
                  ['account', 'Reseller Account'],
                ] as const).map(([value, label]) => (
                  <button key={value} onClick={() => savePayoutMode(value)} disabled={savingMode}
                    className={`px-3 py-2 rounded-lg text-xs border ${
                      payoutMode === value ? 'bg-[#010521] text-white border-[#0D1B3E]' : 'bg-white text-gray-500 border-[#0D1B3E]/15'
                    }`}>
                    {label}
                  </button>
                ))}
              </div>
            </div>
          )}
          {/* Summary cards */}
          <div className="grid grid-cols-3 gap-4 mb-4">
            {[
              { label: 'Pending Review', value: pending,  accent: '#9a6f1e' },
              { label: 'Approved',       value: approved, accent: '#1a7a4a' },
              { label: 'Rejected',       value: rejected, accent: '#e05252' },
            ].map((s) => (
              <div key={s.label} className="bg-white rounded-xl border border-[#0D1B3E]/8 p-4"
                style={{ borderTop: `2px solid ${s.accent}` }}>
                <p className="text-xs text-gray-400 uppercase tracking-wide mb-1">{s.label}</p>
                <p className="text-2xl font-semibold" style={{ color: s.accent }}>{s.value}</p>
              </div>
            ))}
          </div>

          {/* Filter */}
          <div className="flex gap-2 mb-4">
            {(['all', 'pending', 'approved', 'rejected'] as const).map((f) => (
              <button key={f} onClick={() => setStatusFilter(f)}
                className={`text-xs px-3 py-1.5 rounded-lg capitalize transition-colors ${
                  statusFilter === f ? 'bg-[#010521] text-white' : 'bg-white text-gray-400 border border-[#0D1B3E]/10 hover:text-[#0D1B3E]'
                }`}>
                {f}
                {f === 'pending' && pending > 0 && (
                  <span className="ml-1.5 bg-[#9a6f1e] text-white text-[9px] px-1.5 py-0.5 rounded-full">{pending}</span>
                )}
              </button>
            ))}
          </div>

          {/* Table */}
          <div className="bg-white rounded-xl border border-[#0D1B3E]/8 overflow-x-auto">
            <div className="grid min-w-[690px] px-4 py-2 bg-[#F0F2F8]"
              style={{ gridTemplateColumns: '2fr 1fr 2fr 1fr 1fr' }}>
              {[tab === 'resellers' ? 'Reseller' : tab==='loyalty' ? 'Loyalty member' : 'Distributor', 'Type', 'Account Details', 'Status', 'Actions'].map((h) => (
                <p key={h} className="text-xs text-gray-400 uppercase tracking-wide font-medium">{h}</p>
              ))}
            </div>

            {loading ? (
              <div className="py-12 text-center">
                <div className="w-6 h-6 border-2 border-[#C9A84C] border-t-transparent rounded-full animate-spin mx-auto" />
              </div>
            ) : methods.length === 0 ? (
              <p className="text-center text-gray-400 text-sm py-10">No payment methods found.</p>
            ) : (
              methods.map((m) => (
                <div key={m.id} className="grid min-w-[690px] px-4 py-3 border-b border-[#0D1B3E]/5 items-center hover:bg-[#F0F2F8]/50"
                  style={{ gridTemplateColumns: '2fr 1fr 2fr 1fr 1fr' }}>
                  <div>
                    <button className="text-left text-xs font-semibold text-blue-800 underline" onClick={()=>{setReviewError('');setReview(m)}}>{m.user.full_name}</button>
                    <p className="text-[10px] text-gray-400">@{m.user.username}</p>
                    <p className="text-[10px] text-gray-300">
                      {new Date(m.created_at).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' })}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span>{TYPE_ICON[m.type]}</span>
                    <span className="text-xs text-[#0D1B3E]">{TYPE_LABEL[m.type]}</span>
                  </div>
                  <div>
                    {m.bank_name && <p className="text-[10px] text-gray-400">{m.bank_name}</p>}
                    <p className="text-xs font-medium text-[#0D1B3E]">{m.account_name}</p>
                    <p className="text-xs font-mono text-gray-500">**** {m.account_number.slice(-4)}</p>
                  </div>
                  <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium capitalize w-fit ${STATUS_COLOR[m.status]}`}>
                    {m.status}
                  </span>
                  <div className="flex gap-1.5">
                    {m.status === 'pending' && (
                      <>
                        <button onClick={() => {setReviewError('');setReview(m)}} disabled={acting === m.id}
                          className="text-[10px] bg-[#e8f7ef] text-[#1a7a4a] px-2.5 py-1.5 rounded-lg hover:bg-[#d4f0e0] disabled:opacity-50 font-medium">
                          ✓ Approve
                        </button>
                        <button onClick={() => handleAction(m.id, 'rejected')} disabled={acting === m.id}
                          className="text-[10px] bg-[#fdecea] text-[#a03030] px-2.5 py-1.5 rounded-lg hover:bg-[#fcd9d9] disabled:opacity-50 font-medium">
                          ✕ Reject
                        </button>
                      </>
                    )}
                    {m.status === 'approved' && (
                      <button onClick={() => handleAction(m.id, 'rejected')} disabled={acting === m.id}
                        className="text-[10px] bg-[#fdecea] text-[#a03030] px-2.5 py-1.5 rounded-lg hover:bg-[#fcd9d9] disabled:opacity-50">
                        Revoke
                      </button>
                    )}
                    {m.status === 'rejected' && (
                      <button onClick={() => {setReviewError('');setReview(m)}} disabled={acting === m.id}
                        className="text-[10px] bg-[#e8f7ef] text-[#1a7a4a] px-2.5 py-1.5 rounded-lg hover:bg-[#d4f0e0] disabled:opacity-50">
                        Re-approve
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </>
      )}

      {/* ── ADD METHOD MODAL ── */}
      {showForm && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-md shadow-xl">
            <div className="bg-[#010521] px-5 py-4 rounded-t-2xl flex items-center justify-between">
              <h2 className="text-white font-semibold text-sm">Add Payment Method</h2>
              <button onClick={() => setShowForm(false)} className="text-white/50 hover:text-white text-lg">✕</button>
            </div>
            <div className="p-5 space-y-4">
              {/* Type selector */}
              <div>
                <label className="block text-xs text-gray-400 mb-2">Payment Type</label>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { key: 'gcash',         label: 'GCash',         icon: '📱' },
                    { key: 'bank_transfer', label: 'Bank Transfer', icon: '🏦' },
                  ].map((t) => (
                    <button key={t.key} onClick={() => setForm({ ...form, type: t.key })}
                      className={`flex items-center gap-2 px-3 py-3 rounded-xl border-2 transition-colors text-sm ${
                        form.type === t.key
                          ? 'border-[#C9A84C] bg-[#fef9ee] text-[#0D1B3E]'
                          : 'border-[#0D1B3E]/10 text-gray-400 hover:border-[#0D1B3E]/30'
                      }`}>
                      <span>{t.icon}</span>
                      <span className="font-medium">{t.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              {form.type === 'bank_transfer' && (
                <div>
                  <label className="block text-xs text-gray-400 mb-1">Bank Name <span className="text-[#C9A84C]">*</span></label>
                  <input value={form.bank_name} onChange={(e) => setForm({ ...form, bank_name: e.target.value })}
                    placeholder="e.g. BDO, BPI, UnionBank"
                    className="w-full bg-[#F0F2F8] border border-[#0D1B3E]/15 rounded-lg px-3 py-2 text-sm outline-none focus:border-[#C9A84C]" />
                </div>
              )}

              <div>
                <label className="block text-xs text-gray-400 mb-1">Account Name <span className="text-[#C9A84C]">*</span></label>
                <input value={form.account_name} onChange={(e) => setForm({ ...form, account_name: e.target.value })}
                  placeholder="Full name on account"
                  className="w-full bg-[#F0F2F8] border border-[#0D1B3E]/15 rounded-lg px-3 py-2 text-sm outline-none focus:border-[#C9A84C]" />
              </div>

              <div>
                <label className="block text-xs text-gray-400 mb-1">
                  {form.type === 'gcash' ? 'GCash Number' : 'Account Number'} <span className="text-[#C9A84C]">*</span>
                </label>
                <input value={form.account_number} onChange={(e) => setForm({ ...form, account_number: e.target.value })}
                  placeholder={form.type === 'gcash' ? '09XX XXX XXXX' : 'Account number'}
                  className="w-full bg-[#F0F2F8] border border-[#0D1B3E]/15 rounded-lg px-3 py-2 text-sm outline-none focus:border-[#C9A84C]" />
              </div>

              {formError && <p className="text-xs text-[#a03030]">{formError}</p>}

              <div className="flex gap-2 pt-1">
                <button onClick={() => setShowForm(false)}
                  className="flex-1 bg-[#F0F2F8] text-[#0D1B3E] text-sm rounded-lg py-2.5 hover:bg-[#e4e7f0]">
                  Cancel
                </button>
                <button onClick={handleSubmit} disabled={submitting}
                  className="flex-1 bg-[#C9A84C] text-white text-sm rounded-lg py-2.5 hover:bg-[#b8963e] disabled:opacity-50 font-medium">
                  {submitting ? 'Adding...' : 'Add Method'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

    </div>
  )
}
