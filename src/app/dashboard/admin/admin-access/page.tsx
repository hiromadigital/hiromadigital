'use client'

import { FormEvent, useEffect, useState } from 'react'
import PasswordInput from '@/app/components/ui/PasswordInput'
import { ADMIN_ACCESS_ROLES } from '@/app/lib/adminAccessPolicy'

type Account = { user_id: string; access_role: string; is_active: boolean; created_at: string; user?: { full_name: string; username: string; email: string | null; mobile: string } }
const empty = { full_name: '', username: '', mobile: '', email: '', password: '', access_role: 'viewer' }

export default function AdminAccessPage() {
  const [accounts, setAccounts] = useState<Account[]>([])
  const [owner, setOwner] = useState<{ full_name: string; username: string } | null>(null)
  const [form, setForm] = useState(empty)
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  async function load() {
    try {
      const response = await fetch('/api/admin/admin-access', { cache: 'no-store' })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Unable to load admin accounts.')
      setAccounts(data.accounts); setOwner(data.owner)
    } catch (error) { setError(error instanceof Error ? error.message : 'Unable to load admin accounts.') }
    finally { setLoading(false) }
  }
  useEffect(() => { void load() }, [])
  async function save(method: 'POST' | 'PATCH', body: object) {
    setBusy(true); setError(''); setSuccess('')
    try {
      const response = await fetch('/api/admin/admin-access', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Unable to save admin access.')
      if (method === 'POST') setForm(empty)
      setSuccess(method === 'POST' ? 'Admin account created. Sign in using the Admin portal.' : 'Admin access updated. Existing sessions have been signed out.')
      await load()
    } catch (error) { setError(error instanceof Error ? error.message : 'Unable to save admin access.') }
    finally { setBusy(false) }
  }
  function submit(event: FormEvent) { event.preventDefault(); void save('POST', form) }
  return <section className="mx-auto max-w-6xl space-y-5">
    <div><p className="text-[10px] font-semibold uppercase tracking-[.2em] text-[#C9A84C]">Hiroma HQ · Security</p><h1 className="mt-1 text-2xl font-semibold text-[#0D1B3E]">Admin Access</h1><p className="mt-1 text-sm text-gray-500">Manage individual governance accounts. Employee accounts remain in Staff Access.</p></div>
    <div className="grid gap-3 sm:grid-cols-3">{ADMIN_ACCESS_ROLES.map(role => <div key={role.key} className="rounded-2xl border border-[#0D1B3E]/10 bg-white p-4"><h2 className="text-sm font-semibold text-[#0D1B3E]">{role.label}</h2><p className="mt-1 text-xs leading-relaxed text-gray-500">{role.description}</p></div>)}</div>
    <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-relaxed text-amber-900">Makers submit Product and System Settings changes in Change Approvals. An independent Approver or Owner must approve before changes take effect. Viewers can read requests and history. Other delegated actions remain read-only.</p>
    {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    {success && <p role="status" className="rounded-xl bg-green-50 p-3 text-sm text-green-700">{success}</p>}
    <div className="grid gap-5 xl:grid-cols-[1fr_1fr]">
      <form onSubmit={submit} className="h-fit space-y-4 rounded-2xl bg-white p-5 shadow-sm">
        <div><h2 className="font-semibold text-[#0D1B3E]">Create admin account</h2><p className="mt-1 text-xs text-gray-400">Only the Admin Owner can create accounts and assign roles.</p></div>
        <div className="grid gap-3 sm:grid-cols-2">{(['full_name', 'username', 'mobile', 'email', 'password'] as const).map(key => <label key={key} className={key === 'password' ? 'sm:col-span-2' : ''}><span className="mb-1 block text-xs capitalize text-gray-600">{key.replace('_', ' ')}{key === 'email' ? ' (optional)' : ''}</span><PasswordInput required={key !== 'email'} type={key === 'password' ? 'password' : key === 'email' ? 'email' : 'text'} minLength={key === 'password' ? 12 : undefined} maxLength={key === 'password' ? 128 : undefined} autoComplete={key === 'password' ? 'new-password' : 'off'} value={form[key]} onChange={event => setForm({ ...form, [key]: event.target.value })} className="w-full rounded-xl border px-3 py-2.5 text-sm" /></label>)}</div>
        <label className="block"><span className="mb-1 block text-xs text-gray-600">Admin role</span><select value={form.access_role} onChange={event => setForm({ ...form, access_role: event.target.value })} className="w-full rounded-xl border px-3 py-2.5 text-sm">{ADMIN_ACCESS_ROLES.map(role => <option key={role.key} value={role.key}>{role.label}</option>)}</select></label>
        <p className="text-xs text-gray-400">Use a unique password of at least 12 characters. Admins sign in at /login/admin and can change their own password in Account Security.</p>
        <button disabled={busy || loading || !owner} className="rounded-xl bg-[#C9A84C] px-4 py-2.5 text-sm font-semibold text-[#0D1B3E] disabled:opacity-50">{busy ? 'Saving…' : 'Create Admin Account'}</button>
      </form>
      <section className="h-fit overflow-hidden rounded-2xl bg-white shadow-sm"><h2 className="border-b p-5 font-semibold text-[#0D1B3E]">Admin accounts</h2>
        {owner && <div className="border-b p-4"><span className="float-right rounded-full bg-[#C9A84C]/15 px-3 py-1 text-xs font-semibold text-[#9a6f1e]">Owner</span><b className="block text-sm">{owner.full_name}</b><small className="text-gray-400">@{owner.username} · Full control</small></div>}
        {loading ? <p className="p-5 text-sm text-gray-400">Loading admin accounts…</p> : accounts.length === 0 ? <p className="p-5 text-sm text-gray-400">No additional admin accounts yet.</p> : accounts.map(account => <div key={account.user_id} className="space-y-3 border-b p-4">
          <div><b className="block text-sm">{account.user?.full_name || 'Admin account'}</b><small className="text-gray-400">@{account.user?.username} · Created {new Date(account.created_at).toLocaleDateString('en-PH', { timeZone: 'Asia/Manila' })}</small></div>
          <div className="flex flex-wrap items-center gap-3"><select aria-label={`Role for ${account.user?.username}`} disabled={busy} value={account.access_role} onChange={event => void save('PATCH', { user_id: account.user_id, access_role: event.target.value })} className="rounded-xl border px-3 py-2 text-xs">{ADMIN_ACCESS_ROLES.map(role => <option key={role.key} value={role.key}>{role.label}</option>)}</select><button disabled={busy} onClick={() => void save('PATCH', { user_id: account.user_id, is_active: !account.is_active })} className={`rounded-full px-3 py-1.5 text-xs ${account.is_active ? 'bg-green-50 text-green-700' : 'bg-gray-100 text-gray-500'}`}>{account.is_active ? 'Active · Deactivate' : 'Inactive · Reactivate'}</button></div>
        </div>)}
      </section>
    </div>
  </section>
}
