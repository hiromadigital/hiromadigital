'use client'

import PasswordInput from '@/app/components/ui/PasswordInput'
import { useState, useEffect, useId, useRef } from 'react'
import PasskeySettings from '@/app/components/security/PasskeySettings'
import DistributorSecurityPinSettings from '@/app/components/security/DistributorSecurityPinSettings'
import ProfilePhotoUploader from '@/app/components/profile/ProfilePhotoUploader'
import ProductBinaryMatchSettings from '@/app/components/admin/ProductBinaryMatchSettings'
import PackageBinaryCapSettings from '@/app/components/admin/PackageBinaryCapSettings'
import PackageBinaryRewardSettings from '@/app/components/admin/PackageBinaryRewardSettings'
import RegistrationBonusSettings from '@/app/components/admin/RegistrationBonusSettings'
import { readSettingsResponse } from '@/app/lib/settingsResponse'

// ============================================================
// TYPES
// ============================================================

interface AdminProfile {
  id: string
  full_name: string
  username: string
  email: string | null
  mobile: string
  profile_photo: string | null
}

// ============================================================
// SECTION COMPONENT
// ============================================================

function SettingsSection({
  title,
  desc,
  children,
}: {
  title: string
  desc: string
  children: React.ReactNode
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const titleId = useId()
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (open && !dialog.current?.open) dialog.current?.showModal()
  }, [open])

  return (
    <>
      <button
        ref={trigger}
        type="button"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left hover:bg-slate-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#0D1B3E]"
      >
        <span>
          <span className="block text-sm font-semibold text-[#0D1B3E]">{title}</span>
          <span className="mt-0.5 block text-xs text-slate-600">{desc}</span>
        </span>
        <span aria-hidden="true" className="text-lg text-slate-500">›</span>
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        onClose={() => { setOpen(false); trigger.current?.focus() }}
        className="fixed inset-0 m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-2xl overflow-y-auto rounded-xl bg-white text-[#0D1B3E] shadow-xl backdrop:bg-slate-950/50"
      >
        <div className="sticky top-0 z-10 flex items-center justify-between gap-4 border-b border-slate-200 bg-white px-5 py-4">
          <h2 id={titleId} className="font-semibold">{title}</h2>
          <button type="button" autoFocus onClick={() => dialog.current?.close()} className="rounded-md px-3 py-2 text-sm hover:bg-slate-100">
            Close
          </button>
        </div>
        {open && <div className="p-5">{children}</div>}
      </dialog>
    </>
  )
}

// ============================================================
// PAGE
// ============================================================

export default function SettingsPage() {
  const [profile, setProfile] = useState<AdminProfile | null>(null)
  const [loading, setLoading] = useState(true)

  // Profile form
  const [profilePhoto, setProfilePhoto] = useState<string | null>(null)
  const [profileForm, setProfileForm] = useState({
    full_name: '',
    email: '',
    mobile: '',
  })
  const [profileSaving, setProfileSaving] = useState(false)
  const [profileSuccess, setProfileSuccess] = useState('')
  const [profileError, setProfileError] = useState('')
  const [profileSecurityPin, setProfileSecurityPin] = useState('')

  // Password form
  const [passwordForm, setPasswordForm] = useState({
    current_password: '',
    new_password: '',
    confirm_password: '',
  })
  const [passwordSaving, setPasswordSaving] = useState(false)
  const [passwordSuccess, setPasswordSuccess] = useState('')
  const [passwordError, setPasswordError] = useState('')
  const [pointExpiryYears, setPointExpiryYears] = useState('3')
  const [pointExpiryPin, setPointExpiryPin] = useState('')
  const [pointExpirySaving, setPointExpirySaving] = useState(false)
  const [pointExpiryMessage, setPointExpiryMessage] = useState('')
  const [pointExpiryError, setPointExpiryError] = useState('')
  const [pointExpiryReady, setPointExpiryReady] = useState(false)
  const [pointExpirySummary, setPointExpirySummary] = useState({ active_points: 0, expiring_next_90_days: 0, expired_points: 0, due_pending_points: 0 })



  useEffect(() => {
    fetch('/api/auth/me')
      .then((r) => r.json())
      .then((data) => {
        if (data.user) {
          setProfile(data.user)
          setProfilePhoto(data.user.profile_photo || null)
          setProfileForm({
            full_name: data.user.full_name,
            email: data.user.email || '',
            mobile: data.user.mobile,
          })
        }
      })
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => {
    fetch('/api/admin/settings/binary-point-expiry', { cache: 'no-store' })
      .then(async (response) => {
        const payload = await readSettingsResponse<{ years: number; summary: typeof pointExpirySummary }>(response, 'Unable to load point expiry policy.')
        setPointExpiryYears(String(payload.years))
        setPointExpirySummary(payload.summary || { active_points: 0, expiring_next_90_days: 0, expired_points: 0, due_pending_points: 0 })
        setPointExpiryReady(true)
      })
      .catch((error) => setPointExpiryError(error instanceof Error ? error.message : 'Unable to load point expiry policy.'))
  }, [])

  const handleProfileSave = async () => {
    if (!profileForm.full_name || !profileForm.mobile) {
      setProfileError('Full name and mobile are required.')
      return
    }
    if (!/^\d{6}$/.test(profileSecurityPin)) {
      setProfileError('Enter your six-digit Security PIN to update your profile.')
      return
    }
    setProfileSaving(true)
    setProfileError('')
    setProfileSuccess('')

    const res = await fetch('/api/admin/settings/profile', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...profileForm, security_pin: profileSecurityPin }),
    })
    const data = await res.json()

    if (!res.ok) {
      setProfileError(data.error || 'Failed to update profile.')
    } else {
      setProfileSuccess('Profile updated successfully!')
      setProfileSecurityPin('')
      setTimeout(() => setProfileSuccess(''), 3000)
    }
    setProfileSaving(false)
  }

  const handlePasswordSave = async () => {
    if (!passwordForm.current_password || !passwordForm.new_password) {
      setPasswordError('All password fields are required.')
      return
    }
    if (passwordForm.new_password !== passwordForm.confirm_password) {
      setPasswordError('New passwords do not match.')
      return
    }
    if (passwordForm.new_password.length < 8) {
      setPasswordError('New password must be at least 8 characters.')
      return
    }

    setPasswordSaving(true)
    setPasswordError('')
    setPasswordSuccess('')

    const res = await fetch('/api/admin/settings/password', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        current_password: passwordForm.current_password,
        new_password: passwordForm.new_password,
      }),
    })
    const data = await res.json()

    if (!res.ok) {
      setPasswordError(data.error || 'Failed to update password.')
    } else {
      setPasswordSuccess('Password updated successfully!')
      setPasswordForm({ current_password: '', new_password: '', confirm_password: '' })
      setTimeout(() => setPasswordSuccess(''), 3000)
    }
    setPasswordSaving(false)
  }

  const handlePointExpirySave = async () => {
    setPointExpirySaving(true)
    setPointExpiryError('')
    setPointExpiryMessage('')
    try {
      const response = await fetch('/api/admin/settings/binary-point-expiry', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ years: Number(pointExpiryYears), security_pin: pointExpiryPin }),
      })
      const payload = await readSettingsResponse<{ years: number; message: string }>(response, 'Unable to update point expiry policy.')
      setPointExpiryYears(String(payload.years))
      setPointExpiryPin('')
      setPointExpiryMessage(payload.message)
    } catch (error) {
      setPointExpiryError(error instanceof Error ? error.message : 'Unable to update point expiry policy.')
    } finally {
      setPointExpirySaving(false)
    }
  }



  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="w-6 h-6 border-2 border-[#C9A84C] border-t-transparent rounded-full animate-spin" />
      </div>
    )
  }

  return (
    <div className="max-w-3xl mx-auto">

      {/* Header */}
      <div className="mb-6">
        <h1 className="text-xl font-semibold text-[#0D1B3E]">Settings</h1>
        <p className="text-sm text-gray-400 mt-0.5">
          Manage your account and system configuration
        </p>
      </div>

      <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">

        {/* Profile Settings */}
        <SettingsSection
          title="Admin profile"
          desc="Update your name, email and mobile number"
        >
          <div className="flex flex-col gap-3">
            <ProfilePhotoUploader profilePhoto={profilePhoto} fullName={profileForm.full_name} onChange={setProfilePhoto} />
            <div>
              <label className="block text-xs text-gray-400 mb-1">
                Username
              </label>
              <input
                value={profile?.username || ''}
                disabled
                className="w-full bg-[#F0F2F8] border border-[#0D1B3E]/10 rounded-lg px-3 py-2 text-sm text-gray-400 cursor-not-allowed"
              />
              <p className="text-xs text-gray-400 mt-1">Username cannot be changed</p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-gray-400 mb-1">
                  Full name <span className="text-[#C9A84C]">*</span>
                </label>
                <input
                  value={profileForm.full_name}
                  onChange={(e) => setProfileForm({ ...profileForm, full_name: e.target.value })}
                  className="w-full bg-[#F0F2F8] border border-[#0D1B3E]/15 rounded-lg px-3 py-2 text-sm text-[#0D1B3E] outline-none focus:border-[#C9A84C]"
                />
              </div>
              <div>
                <label className="block text-xs text-gray-400 mb-1">
                  Mobile <span className="text-[#C9A84C]">*</span>
                </label>
                <input
                  value={profileForm.mobile}
                  onChange={(e) => setProfileForm({ ...profileForm, mobile: e.target.value })}
                  className="w-full bg-[#F0F2F8] border border-[#0D1B3E]/15 rounded-lg px-3 py-2 text-sm text-[#0D1B3E] outline-none focus:border-[#C9A84C]"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs text-gray-400 mb-1">Email</label>
              <input
                value={profileForm.email}
                onChange={(e) => setProfileForm({ ...profileForm, email: e.target.value })}
                placeholder="admin@hiroma.com"
                className="w-full bg-[#F0F2F8] border border-[#0D1B3E]/15 rounded-lg px-3 py-2 text-sm text-[#0D1B3E] outline-none focus:border-[#C9A84C]"
              />
            </div>
            <div>
              <label className="block text-xs text-gray-400 mb-1">
                Security PIN <span className="text-[#C9A84C]">*</span>
              </label>
              <input
                type="password"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={profileSecurityPin}
                onChange={(e) => setProfileSecurityPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="Enter your six-digit PIN to confirm"
                className="w-full bg-[#F0F2F8] border border-[#0D1B3E]/15 rounded-lg px-3 py-2 text-sm text-[#0D1B3E] outline-none focus:border-[#C9A84C]"
              />
              <p className="text-xs text-gray-400 mt-1">Required to change official identity or contact information.</p>
            </div>

            {profileError && (
              <div className="bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                <p className="text-red-500 text-xs">{profileError}</p>
              </div>
            )}
            {profileSuccess && (
              <div className="bg-[#e8f7ef] border border-[#1a7a4a]/30 rounded-lg px-3 py-2">
                <p className="text-[#1a7a4a] text-xs">{profileSuccess}</p>
              </div>
            )}

            <button
              onClick={handleProfileSave}
              disabled={profileSaving}
              className="bg-[#C9A84C] text-[#0D1B3E] font-semibold text-sm rounded-lg py-2.5 hover:bg-[#E8C96A] transition-colors disabled:opacity-60 w-fit px-6"
            >
              {profileSaving ? 'Saving...' : 'Save profile'}
            </button>
          </div>
        </SettingsSection>

        {/* Password Settings */}
        <SettingsSection
          title="Change password"
          desc="Update your admin account password"
        >
          <div className="flex flex-col gap-3">
            <div>
              <label className="block text-xs text-gray-400 mb-1">
                Current password <span className="text-[#C9A84C]">*</span>
              </label>
              <PasswordInput
                type="password"
                value={passwordForm.current_password}
                onChange={(e) => setPasswordForm({ ...passwordForm, current_password: e.target.value })}
                placeholder="Enter current password"
                className="w-full bg-[#F0F2F8] border border-[#0D1B3E]/15 rounded-lg px-3 py-2 text-sm text-[#0D1B3E] outline-none focus:border-[#C9A84C]"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-gray-400 mb-1">
                  New password <span className="text-[#C9A84C]">*</span>
                </label>
                <PasswordInput
                  type="password"
                  value={passwordForm.new_password}
                  onChange={(e) => setPasswordForm({ ...passwordForm, new_password: e.target.value })}
                  placeholder="Min. 8 characters"
                  className="w-full bg-[#F0F2F8] border border-[#0D1B3E]/15 rounded-lg px-3 py-2 text-sm text-[#0D1B3E] outline-none focus:border-[#C9A84C]"
                />
              </div>
              <div>
                <label className="block text-xs text-gray-400 mb-1">
                  Confirm new password <span className="text-[#C9A84C]">*</span>
                </label>
                <PasswordInput
                  type="password"
                  value={passwordForm.confirm_password}
                  onChange={(e) => setPasswordForm({ ...passwordForm, confirm_password: e.target.value })}
                  placeholder="Re-enter new password"
                  className="w-full bg-[#F0F2F8] border border-[#0D1B3E]/15 rounded-lg px-3 py-2 text-sm text-[#0D1B3E] outline-none focus:border-[#C9A84C]"
                />
              </div>
            </div>

            {passwordError && (
              <div className="bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                <p className="text-red-500 text-xs">{passwordError}</p>
              </div>
            )}
            {passwordSuccess && (
              <div className="bg-[#e8f7ef] border border-[#1a7a4a]/30 rounded-lg px-3 py-2">
                <p className="text-[#1a7a4a] text-xs">{passwordSuccess}</p>
              </div>
            )}

            <button
              onClick={handlePasswordSave}
              disabled={passwordSaving}
              className="bg-[#010521] text-white font-semibold text-sm rounded-lg py-2.5 hover:bg-[#1A2F5E] transition-colors disabled:opacity-60 w-fit px-6"
            >
              {passwordSaving ? 'Updating...' : 'Update password'}
            </button>
          </div>
        </SettingsSection>

        <SettingsSection title="Security PIN" desc="Manage your PIN for sensitive actions.">
          <DistributorSecurityPinSettings />
        </SettingsSection>

        <SettingsSection title="Passkeys" desc="Manage passkeys for your account.">
          <PasskeySettings />
        </SettingsSection>

        <SettingsSection title="New registration bonuses" desc="Schedule Direct Referral and Package Binary ON/OFF policies.">
          <RegistrationBonusSettings />
        </SettingsSection>
        <SettingsSection title="Package Binary cap" desc="Manage daily limits and unmatched points.">
          <PackageBinaryCapSettings />
        </SettingsSection>
        <SettingsSection title="Product Binary matching" desc="Set the product units required on each leg.">
          <ProductBinaryMatchSettings />
        </SettingsSection>
        <SettingsSection title="Package Binary rewards" desc="Manage reward settings for packages.">
          <PackageBinaryRewardSettings />
        </SettingsSection>

        <SettingsSection
          title="Package Binary point expiry"
          desc="Control how long unmatched left and right Package Binary points remain valid"
        >
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-lg bg-[#F0F2F8] p-3"><p className="text-xs text-gray-400">Active unmatched points</p><p className="mt-1 font-bold text-[#0D1B3E]">{pointExpirySummary.active_points.toLocaleString()}</p></div>
              <div className="rounded-lg bg-amber-50 p-3"><p className="text-xs text-amber-700">Expiring within 90 days</p><p className="mt-1 font-bold text-amber-800">{pointExpirySummary.expiring_next_90_days.toLocaleString()}</p></div>
              <div className="rounded-lg bg-slate-50 p-3"><p className="text-xs text-gray-400">Lifetime expired points</p><p className="mt-1 font-bold text-[#0D1B3E]">{pointExpirySummary.expired_points.toLocaleString()}</p></div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs text-gray-500">Expiry term in years</label>
                <input type="number" min="1" max="20" step="1" value={pointExpiryYears} onChange={(event) => setPointExpiryYears(event.target.value)} className="w-full rounded-lg border border-[#0D1B3E]/15 bg-[#F0F2F8] px-3 py-2 text-sm text-[#0D1B3E] outline-none focus:border-[#C9A84C]" />
              </div>
              <div>
                <label className="mb-1 block text-xs text-gray-500">Admin Security PIN</label>
                <PasswordInput type="password" inputMode="numeric" maxLength={6} value={pointExpiryPin} onChange={(event) => setPointExpiryPin(event.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="6-digit PIN" className="w-full rounded-lg border border-[#0D1B3E]/15 bg-[#F0F2F8] px-3 py-2 text-sm text-[#0D1B3E] outline-none focus:border-[#C9A84C]" />
              </div>
            </div>
            <p className="text-xs leading-5 text-gray-500">The default is three years. A policy change recalculates the expiry date of all unexpired point lots from each lot’s original generation date. Previously expired points remain expired and auditable.</p>
            {pointExpirySummary.due_pending_points > 0 && <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">{pointExpirySummary.due_pending_points.toLocaleString()} points have reached their expiry date and are queued for the daily expiry job. They cannot be used in a new pairing.</p>}
            {pointExpiryError && <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-600">{pointExpiryError}</p>}
            {pointExpiryMessage && <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700">{pointExpiryMessage}</p>}
            <button type="button" onClick={() => void handlePointExpirySave()} disabled={!pointExpiryReady || pointExpirySaving || pointExpiryPin.length !== 6} className="rounded-lg bg-[#0D1B3E] px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{pointExpirySaving ? 'Saving policy…' : 'Save point expiry policy'}</button>
          </div>
        </SettingsSection>

        {/* Danger Zone */}
        <SettingsSection
          title="System info"
          desc="Current system configuration"
        >
          <div className="flex flex-col gap-2">
            {[
              { label: 'App name', value: 'Hiroma' },
              { label: 'Currency', value: 'Philippine Peso (PHP)' },
              { label: 'Binary structure', value: 'Left leg + Right leg' },
              { label: 'Payout mode', value: 'Manual (admin approval required)' },
              { label: 'Auth mode', value: 'Username + Password (JWT)' },
              { label: 'Database', value: 'PostgreSQL via Supabase' },
              { label: 'Version', value: '1.0.0' },
            ].map((item) => (
              <div key={item.label} className="flex justify-between py-2 border-b border-[#0D1B3E]/5">
                <span className="text-xs text-gray-400">{item.label}</span>
                <span className="text-xs font-medium text-[#0D1B3E]">{item.value}</span>
              </div>
            ))}
          </div>
        </SettingsSection>

      </div>
    </div>
  )
}
