'use client'

import { useEffect, useState, type FormEvent } from 'react'
import { readSettingsResponse } from '@/app/lib/settingsResponse'

type Version = { id: string; revision: string; direct_referral_enabled: boolean; package_binary_enabled: boolean; effective_at: string; reason: string }
type PolicyResponse = { latest_id: string | null; current: { direct_referral_enabled: boolean; package_binary_enabled: boolean }; versions: Version[]; retained: { registrations: number; direct_amount: string; binary_amount: string } }
const localTime = () => { const d = new Date(Date.now() + 5 * 60_000); return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16) }
const phTime = (at: string) => new Date(at).toLocaleString('en-PH', { timeZone: 'Asia/Manila' })

export default function RegistrationBonusSettings() {
  const [data, setData] = useState<PolicyResponse | null>(null)
  const [direct, setDirect] = useState(true)
  const [binary, setBinary] = useState(true)
  const [effective, setEffective] = useState('')
  const [reason, setReason] = useState('')
  const [acknowledged, setAcknowledged] = useState(false)
  const [pin, setPin] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('Loading registration bonus policy…')

  async function load() {
    const response = await fetch('/api/admin/settings/registration-bonuses', { cache: 'no-store' })
    const result = await readSettingsResponse<PolicyResponse>(response, 'Unable to load registration bonus controls.')
    setData(result)
    setDirect(result.current.direct_referral_enabled)
    setBinary(result.current.package_binary_enabled)
    return result
  }
  useEffect(() => {
    setEffective(localTime())
    void load().then(() => setMessage('')).catch(error => setMessage(error.message))
  }, [])

  async function save(event: FormEvent) {
    event.preventDefault()
    if (!data || busy) return
    setBusy(true)
    setMessage('Saving policy…')
    try {
      const response = await fetch('/api/admin/settings/registration-bonuses', { method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ direct_referral_enabled: direct, package_binary_enabled: binary,
          effective_at: new Date(effective).toISOString(), expected_latest_id: data.latest_id,
          apply_to_unused_pins: acknowledged, reason, securityPin: pin }) })
      const result = await readSettingsResponse<{ effective_at: string }>(response, 'Unable to save the registration bonus policy.')
      setPin('')
      setAcknowledged(false)
      setReason('')
      await load()
      setMessage(`Policy scheduled for ${phTime(result.effective_at)} Philippine time. Review the history below.`)
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Unable to confirm the policy. Reload before retrying.') }
    finally { setBusy(false) }
  }

  return <div className="space-y-4 text-sm text-[#0D1B3E]">
    <p>Control bonuses from new reseller registrations, including registrations using already-issued unused PINs. Product Binary, Unilevel, sponsor links and placement stay separate. Previously earned balances are preserved.</p>
    <p>Package prices and issued PIN allocations are preserved. Disabled allocations are recorded as company-retained funds; they do not become wallet income or new Package Binary volume. These controls do not change package-upgrade rules.</p>
    {data && <>
      <p className="rounded-lg bg-[#F0F2F8] p-3">Current registration bonuses: Direct Referral <strong>{data.current.direct_referral_enabled ? 'ON' : 'OFF'}</strong>; Package Binary <strong>{data.current.package_binary_enabled ? 'ON' : 'OFF'}</strong>.</p>
      <p>All-time policy-retained allocations: Direct Referral ₱{Number(data.retained.direct_amount).toLocaleString('en-PH', { minimumFractionDigits: 2 })}; Package Binary ₱{Number(data.retained.binary_amount).toLocaleString('en-PH', { minimumFractionDigits: 2 })}, across {data.retained.registrations} registrations. These are company-retained allocations, not member wallet earnings.</p>
      <form onSubmit={save} className="space-y-3">
        <fieldset disabled={busy} className="space-y-3">
          <label className="flex items-center gap-2"><input type="checkbox" checked={direct} onChange={e => setDirect(e.target.checked)} /> Direct Referral bonus for new registrations</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={binary} onChange={e => setBinary(e.target.checked)} /> Package Binary bonus and volume from new registrations</label>
          <label className="block">Effective time (your local time)<input required type="datetime-local" value={effective} onChange={e => setEffective(e.target.value)} className="mt-1 block rounded border p-2" /></label>
          <p className="text-gray-600">Choose at least one minute ahead. Policies are versioned and cannot rewrite completed registrations. Review all scheduled versions before saving.</p>
          <label className="block">Reason<textarea required minLength={10} maxLength={500} value={reason} onChange={e => setReason(e.target.value)} className="mt-1 block w-full rounded border p-2" /></label>
          <label className="block">Admin Security PIN<input required type="password" autoComplete="off" inputMode="numeric" maxLength={6} value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, ''))} className="mt-1 block rounded border p-2" /></label>
          <label className="flex items-start gap-2"><input required type="checkbox" checked={acknowledged} onChange={e => setAcknowledged(e.target.checked)} /> I confirm this applies to future registrations using existing unused PINs. Previously completed transactions will keep their original policy.</label>
        </fieldset>
        <button disabled={busy || !acknowledged || !/^\d{6}$/.test(pin)} className="rounded bg-[#0D1B3E] px-4 py-2 text-white disabled:opacity-40">{busy ? 'Saving…' : 'Schedule registration bonus policy'}</button>
      </form>
      <button type="button" disabled={busy} className="underline" onClick={() => { void load().then(() => setMessage('Policy refreshed.')).catch(e => setMessage(e.message)) }}>Refresh current policy</button>
      {data.versions.length > 0 && <div className="space-y-2"><h3 className="font-semibold">Recent policy versions (Philippine time)</h3>{data.versions.map(v => <div key={v.id} className="rounded border p-3"><p>Version {v.revision} · {phTime(v.effective_at)}</p><p>Direct Referral: {v.direct_referral_enabled ? 'ON' : 'OFF'} · Package Binary: {v.package_binary_enabled ? 'ON' : 'OFF'}</p><p className="text-gray-600">{v.reason}</p></div>)}</div>}
    </>}
    <p role="status">{message}</p>
  </div>
}
