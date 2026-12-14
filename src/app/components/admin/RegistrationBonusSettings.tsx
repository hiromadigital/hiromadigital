'use client'

import { useEffect, useState } from 'react'
import { readSettingsResponse } from '@/app/lib/settingsResponse'
type RetirementResponse = { retirement: { effective_at: string; version: string }; retained: { registrations: number; direct_amount: string; binary_amount: string } }

export default function RegistrationBonusSettings() {
  const [data, setData] = useState<RetirementResponse | null>(null)
  const [message, setMessage] = useState('Loading compensation status…')
  useEffect(() => {
    void fetch('/api/admin/settings/registration-bonuses', { cache: 'no-store' })
      .then(r => readSettingsResponse<RetirementResponse>(r, 'Unable to load compensation status.'))
      .then(result => { setData(result); setMessage('') }).catch(error => setMessage(error.message))
  }, [])
  return <div className="space-y-3 text-sm text-[#0D1B3E]">
    <p>{data ? 'Registration bonuses are retired for new registrations. Registration alone earns no commission or Package Binary volume. Package upgrades are retired.' : 'This release retires registration bonuses and package upgrades after the approved database cutover. Check the status below before assuming retirement is active.'}</p>
    <p>Referrer links, left/right placement, previously earned balances and financial history are preserved. Product Matching Rewards and Team Sales Commission continue through qualifying product sales.</p>
    <p>Product Matching Rewards match <strong>1 PU left + 1 PU right = 1 pair</strong>. The actual payout remains limited by the funded pool and configured maximum; a pair does not guarantee a fixed payment.</p>
    {data && <>
      <p className="rounded-lg bg-[#F0F2F8] p-3">Retirement effective: {new Date(data.retirement.effective_at).toLocaleString('en-PH', { timeZone: 'Asia/Manila' })} Philippine time.</p>
      <p>Recorded company-retained registration allocations: Referrer allocation ₱{Number(data.retained.direct_amount).toLocaleString('en-PH', { minimumFractionDigits: 2 })}; Package Binary ₱{Number(data.retained.binary_amount).toLocaleString('en-PH', { minimumFractionDigits: 2 })}. These are not member wallet earnings.</p>
    </>}
    <p role="status">{message}</p>
  </div>
}
