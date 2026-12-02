'use client'
import { FormEvent, useState } from 'react'
import { useRouter } from 'next/navigation'
import PasswordInput from '@/app/components/ui/PasswordInput'
export default function AccountSecurityPage() {
  const router = useRouter()
  const [form, setForm] = useState({ current_password: '', new_password: '', confirm_password: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(event: FormEvent) {
    event.preventDefault(); setError('')
    if (form.new_password !== form.confirm_password) { setError('New passwords do not match.'); return }
    setBusy(true)
    try {
      const response = await fetch('/api/admin/account-security', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ current_password: form.current_password, new_password: form.new_password }) })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Unable to change password.')
      router.replace('/login/admin')
    } catch (error) { setError(error instanceof Error ? error.message : 'Unable to change password.') }
    finally { setBusy(false) }
  }
  return <section className="mx-auto max-w-xl space-y-5"><div><p className="text-[10px] font-semibold uppercase tracking-[.2em] text-[#C9A84C]">Hiroma HQ · Security</p><h1 className="mt-1 text-2xl font-semibold text-[#0D1B3E]">Account Security</h1><p className="mt-1 text-sm text-gray-500">Change your own password. You will need to sign in again.</p></div><form onSubmit={submit} className="space-y-4 rounded-2xl bg-white p-5 shadow-sm">{(['current_password', 'new_password', 'confirm_password'] as const).map(key => <label key={key} className="block"><span className="mb-1 block text-xs capitalize">{key.replace('_', ' ')}</span><PasswordInput required type="password" value={form[key]} minLength={key === 'current_password' ? undefined : 12} maxLength={128} autoComplete={key === 'current_password' ? 'current-password' : 'new-password'} onChange={event => setForm({ ...form, [key]: event.target.value })} className="w-full rounded-xl border px-3 py-2.5 text-sm" /></label>)}{error && <p role="alert" className="text-sm text-red-600">{error}</p>}<button disabled={busy} className="rounded-xl bg-[#C9A84C] px-4 py-2.5 text-sm font-semibold text-[#0D1B3E] disabled:opacity-50">{busy ? 'Saving…' : 'Change Password'}</button></form></section>
}
