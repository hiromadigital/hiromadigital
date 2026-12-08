'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { validateIdentityDocument } from '@/app/lib/identityDocumentInput'
import { useRouter } from 'next/navigation'
import {
  buildPersonName,
  hasCompletePersonName,
  normalizePersonName,
} from '@/app/lib/nameFormat'
import { generateTemporaryPassword } from '@/app/lib/temporaryPassword'
import LegalNameFields from '@/app/components/registration/LegalNameFields'

interface Pin {
  id: string
  pin_code: string
  package: { id: string; name: string; price: number } | null
}

interface AvailableSlot {
  node_id: string
  user_id: string
  full_name: string
  username: string
  package: string
  left_open: boolean
  right_open: boolean
}

interface SelectedSlot {
  parent_node_id: string
  position: 'left' | 'right'
  parent_username: string
}

interface VerifiedReferral {
  id: string
  full_name: string
  username: string
  package: string | null
  is_hiroma_node: boolean
  daily_cap_reached: boolean
  node_id: string
}

export default function AdminRegisterResellerPage() {
  const router = useRouter()
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1)

  // Step 1 — PIN
  const [pins, setPins] = useState<Pin[]>([])
  const [pinSearch, setPinSearch] = useState('')
  const [pinData, setPinData] = useState<Pin | null>(null)
  const [pinError, setPinError] = useState('')
  const [pinsLoading, setPinsLoading] = useState(false)
  const pinInputRef = useRef<HTMLInputElement>(null)

  // Step 2 — Location (PSGC)
  const [regions, setRegions] = useState<{ code: string; name: string }[]>([])
  const [provinces, setProvinces] = useState<{ code: string; name: string }[]>(
    [],
  )
  const [cityMunis, setCityMunis] = useState<{ code: string; name: string }[]>(
    [],
  )
  const [barangays, setBarangays] = useState<{ code: string; name: string }[]>(
    [],
  )
  const [loadingProv, setLoadingProv] = useState(false)
  const [loadingCity, setLoadingCity] = useState(false)
  const [loadingBarangays, setLoadingBarangays] = useState(false)
  const [location, setLocation] = useState({
    region_code: '',
    region_name: '',
    province_code: '',
    province_name: '',
    city_muni_code: '',
    city_muni_name: '',
    barangay_code: '',
    barangay_name: '',
    street: '',
    zip_code: '',
  })

  // Step 3 — Referral & slot
  const [referralInput, setReferralInput] = useState('')
  const [referralData, setReferralData] = useState<VerifiedReferral | null>(
    null,
  )
  const [referralError, setReferralError] = useState('')
  const [referralLoading, setReferralLoading] = useState(false)
  const [availableSlots, setAvailableSlots] = useState<AvailableSlot[]>([])
  const [slotSearch, setSlotSearch] = useState('')
  const [slotDropdownOpen, setSlotDropdownOpen] = useState(false)
  const [slotsLoading, setSlotsLoading] = useState(false)
  const [selectedSlot, setSelectedSlot] = useState<SelectedSlot | null>(null)

  // Step 4 — Details
  const [form, setForm] = useState({
    full_name: '',
    username: '',
    email: '',
    mobile: '',
    password: '',
    confirmPassword: '',
    first_name: '',
    middle_name: '',
    last_name: '',
    suffix: '',
    no_middle_name: false,
    birthday: '',
    birthplace: '',
    identity_document_type: '',
    identity_document_number: '',
  })
  const [nameCapInfo, setNameCapInfo] = useState<{
    count: number
    max: number
    remaining: number
    remaining_after_registration?: number
    account_number?: number
    first_account?: boolean
    proposed_username?: string
    ready?: boolean
    error?: string
    confirmation_required?: boolean
    matching_usernames?: string[]
  } | null>(null)
  const [formLoading, setFormLoading] = useState(false)
  const [agreedToTerms, setAgreedToTerms] = useState(false)
  const [formError, setFormError] = useState('')
  const [identityConfirmation, setIdentityConfirmation] = useState<
    'same' | 'different' | null
  >(null)
  const [identityPromptOpen, setIdentityPromptOpen] = useState(false)
  const [successData, setSuccessData] = useState<{
    id: string
    full_name: string
    username: string
    address: string
    birthday: string
    package: any
  } | null>(null)
  const [smsPromptOpen, setSmsPromptOpen] = useState(false)
  const [smsSending, setSmsSending] = useState(false)
  const [smsStatus, setSmsStatus] = useState<{
    type: 'success' | 'error' | 'skipped'
    message: string
  } | null>(null)
  const [adminId, setAdminId] = useState<string>('')

  // Fetch admin's own unused PINs
  const fetchPins = useCallback(
    (id?: string) => {
      const distId = id || adminId
      if (!distId) return
      setPinsLoading(true)
      fetch(
        `/api/admin/pins?status=unused&all_dates=true&pageSize=200&city_dist_id=${encodeURIComponent(distId)}`,
      )
        .then((r) => r.json())
        .then((d) => setPins(d.pins || []))
        .catch(() => {})
        .finally(() => setPinsLoading(false))
    },
    [adminId],
  )

  // Load admin ID then fetch pins on mount
  useEffect(() => {
    fetch('/api/auth/me')
      .then((r) => r.json())
      .then((data) => {
        const id = data.user?.id || ''
        setAdminId(id)
        fetchPins(id)
      })
      .catch(() => {})
  }, [])

  // Load regions
  useEffect(() => {
    fetch('https://psgc.gitlab.io/api/regions/')
      .then((r) => r.json())
      .then((data) =>
        setRegions(
          data
            .map((r: any) => ({ code: r.code, name: r.name }))
            .sort((a: any, b: any) => a.name.localeCompare(b.name)),
        ),
      )
      .catch(() => {})
  }, [])

  // Load provinces when region changes
  // NCR and some regions have no provinces — cities go directly under the region
  useEffect(() => {
    if (!location.region_code) {
      setProvinces([])
      setCityMunis([])
      return
    }
    setLoadingProv(true)
    setLocation((l) => ({
      ...l,
      province_code: '',
      province_name: '',
      city_muni_code: '',
      city_muni_name: '',
    }))
    setCityMunis([])

    fetch(
      `https://psgc.gitlab.io/api/regions/${location.region_code}/provinces/`,
    )
      .then((r) => r.json())
      .then((data) => {
        if (!Array.isArray(data) || data.length === 0) {
          // No provinces (e.g. NCR) — load cities directly under region
          setProvinces([])
          setLoadingProv(false)
          setLoadingCity(true)
          return fetch(
            `https://psgc.gitlab.io/api/regions/${location.region_code}/cities-municipalities/`,
          )
            .then((r) => r.json())
            .then((cities) => {
              setCityMunis(
                cities
                  .map((c: any) => ({ code: c.code, name: c.name }))
                  .sort((a: any, b: any) => a.name.localeCompare(b.name)),
              )
              setLocation((l) => ({
                ...l,
                province_code: 'DIRECT',
                province_name: '',
              }))
            })
            .catch(() => setCityMunis([]))
            .finally(() => setLoadingCity(false))
        }
        setProvinces(
          data
            .map((p: any) => ({ code: p.code, name: p.name }))
            .sort((a: any, b: any) => a.name.localeCompare(b.name)),
        )
      })
      .catch(() => setProvinces([]))
      .finally(() => setLoadingProv(false))
  }, [location.region_code])

  // Load cities when province changes
  useEffect(() => {
    if (!location.province_code || location.province_code === 'DIRECT') {
      return
    }
    setLoadingCity(true)
    fetch(
      `https://psgc.gitlab.io/api/provinces/${location.province_code}/cities-municipalities/`,
    )
      .then((r) => r.json())
      .then((data) =>
        setCityMunis(
          data
            .map((c: any) => ({ code: c.code, name: c.name }))
            .sort((a: any, b: any) => a.name.localeCompare(b.name)),
        ),
      )
      .catch(() => setCityMunis([]))
      .finally(() => setLoadingCity(false))
    setLocation((l) => ({ ...l, city_muni_code: '', city_muni_name: '' }))
  }, [location.province_code])

  // Load the official PSGC barangays for the selected city or municipality.
  useEffect(() => {
    if (!location.city_muni_code) {
      setBarangays([])
      setLocation((l) => ({ ...l, barangay_code: '', barangay_name: '' }))
      return
    }
    setLoadingBarangays(true)
    setLocation((l) => ({
      ...l,
      barangay_code: '',
      barangay_name: '',
      zip_code: '',
    }))
    fetch(
      `https://psgc.gitlab.io/api/cities-municipalities/${location.city_muni_code}/barangays/`,
    )
      .then((r) => r.json())
      .then((data) =>
        setBarangays(
          data
            .map((b: any) => ({ code: b.code, name: b.name }))
            .sort((a: any, b: any) => a.name.localeCompare(b.name)),
        ),
      )
      .catch(() => setBarangays([]))
      .finally(() => setLoadingBarangays(false))
  }, [location.city_muni_code])

  // Close slot dropdown on outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest('.slot-dropdown-container'))
        setSlotDropdownOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  const resetForm = useCallback(() => {
    setStep(1)
    setPinData(null)
    setPinSearch('')
    setPinError('')
    setLocation({
      region_code: '',
      region_name: '',
      province_code: '',
      province_name: '',
      city_muni_code: '',
      city_muni_name: '',
      barangay_code: '',
      barangay_name: '',
      street: '',
      zip_code: '',
    })
    setReferralInput('')
    setReferralData(null)
    setReferralError('')
    setAvailableSlots([])
    setSlotSearch('')
    setSelectedSlot(null)
    setForm({
      full_name: '',
      first_name: '',
      middle_name: '',
      last_name: '',
      suffix: '',
      no_middle_name: false,
      username: '',
      email: '',
      mobile: '',
      password: '',
      confirmPassword: '',
      birthday: '',
      birthplace: '',
      identity_document_type: '',
      identity_document_number: '',
    })
    setAgreedToTerms(false)
    setNameCapInfo(null)
    setFormError('')
    setIdentityConfirmation(null)
    setIdentityPromptOpen(false)
    setSmsPromptOpen(false)
    setSmsSending(false)
    setSmsStatus(null)
  }, [])

  // Step 3 — Verify referral + load slots
  const verifyReferral = async () => {
    if (!referralInput.trim()) {
      setReferralError('Please enter a referral username.')
      return
    }
    setReferralLoading(true)
    setReferralError('')
    setReferralData(null)
    setAvailableSlots([])
    setSlotSearch('')
    setSelectedSlot(null)

    setSlotsLoading(true)
    try {
      const res = await fetch('/api/city/resellers/verify-referral', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: referralInput.trim().toLowerCase() }),
      })
      const data = await res.json()
      if (!res.ok) {
        setReferralError(data.error || 'Referral not found.')
        return
      }
      setReferralData(data.reseller)
      setAvailableSlots(data.slots || [])
    } catch {
      setReferralError('Unable to verify referral. Please try again.')
    } finally {
      setSlotsLoading(false)
      setReferralLoading(false)
    }
  }

  const checkNameCap = async (
    name: string,
    birthday = form.birthday,
    birthplace = form.birthplace,
    confirmation = identityConfirmation,
  ) => {
    const normalizedName = normalizePersonName(name)
    if (!normalizedName || !birthday || !birthplace.trim()) {
      setNameCapInfo(null)
      setForm((current) => ({
        ...current,
        full_name: normalizedName,
        username: '',
      }))
      return
    }

    const res = await fetch('/api/city/resellers/check-name', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
      body: JSON.stringify({
        name: normalizedName,
        birthday,
        birthplace: birthplace.trim(),
        identity_document_type: form.identity_document_type,
        identity_document_number: form.identity_document_number,
        mobile: form.mobile,
        email: form.email,
        identity_confirmation: confirmation || '',
      }),
    })
    const data = await res.json()
    if (!res.ok) {
      setNameCapInfo(data)
      setForm((current) => ({
        ...current,
        full_name: normalizedName,
        username: '',
      }))
      return
    }
    setNameCapInfo(data)
    if (data.confirmation_required && !confirmation) setIdentityPromptOpen(true)
    const temporaryPassword = generateTemporaryPassword(normalizedName)
    setForm((current) => ({
      ...current,
      full_name: normalizedName,
      username: data.proposed_username || '',
      password: temporaryPassword,
      confirmPassword: temporaryPassword,
    }))
  }
  // Build full address from location
  const fullAddress = [
    location.street,
    location.barangay_name,
    location.city_muni_name,
    location.province_name,
    location.region_name,
    location.zip_code,
  ]
    .filter(Boolean)
    .join(', ')

  // Step 4 — Register
  const handleRegister = async () => {
    try {
      validateIdentityDocument(form.identity_document_type,form.identity_document_number)
    } catch(error) {
      setFormError(error instanceof Error ? error.message : 'Please check the presented ID.')
      return
    }

    if (
      !form.full_name ||
      !form.username ||
      !form.mobile ||
      !form.email ||
      !form.password
    ) {
      setFormError('Please fill in all required fields including email.')
      return
    }
    if (form.password !== form.confirmPassword) {
      setFormError('Passwords do not match.')
      return
    }
    if (!hasCompletePersonName(form.full_name)) {
      if (!form.first_name.trim() || !form.last_name.trim()) {
        setFormError('First name and last name are required.')
        return
      }
      if (!form.no_middle_name && !form.middle_name.trim()) {
        setFormError(
          'Enter the legal middle name or select "This member legally has no middle name."',
        )
        return
      }
      setFormError(
        'Enter the complete legal name: first name, middle name, and last name.',
      )
      return
    }
    if (form.password.length < 6) {
      setFormError('Password must be at least 6 characters.')
      return
    }
    if (nameCapInfo && nameCapInfo.remaining === 0) {
      setFormError(`Maximum accounts reached for "${form.full_name}".`)
      return
    }
    if (!form.birthday) {
      setFormError('Please enter date of birth.')
      return
    }
    if (!form.username) {
      setFormError(
        'Complete the name, date of birth, and place of birth so the system can generate a username.',
      )
      return
    }
    if (!form.birthplace) {
      setFormError('Please enter place of birth.')
      return
    }
    if (!form.identity_document_type || !form.identity_document_number.trim()) {
      setFormError('Please select a valid ID and enter its number.')
      return
    }
    if (nameCapInfo?.confirmation_required && !identityConfirmation) {
      setIdentityPromptOpen(true)
      setFormError('Please confirm the possible matching person.')
      return
    }
    if (!agreedToTerms) {
      setFormError(
        'You must agree to the Terms and Conditions before registering.',
      )
      return
    }
    if (!selectedSlot) {
      setFormError('No placement slot selected.')
      return
    }
    if (!location.city_muni_name) {
      setFormError('Please select a complete location.')
      return
    }
    if (!location.street.trim()) {
      setFormError('House No. / Street / Purok / Subdivision is required.')
      return
    }
    if (!/^\d{4}$/.test(location.zip_code)) {
      setFormError('Please enter a valid 4-digit ZIP code.')
      return
    }
    if (!location.barangay_code || !location.barangay_name) {
      setFormError('Please select an official barangay from the list.')
      return
    }

    setFormLoading(true)
    setFormError('')

    const res = await fetch('/api/admin/resellers/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        full_name: normalizePersonName(form.full_name),
        username: form.username.toLowerCase(),
        email: form.email,
        mobile: form.mobile,
        password: form.password,
        first_name: form.first_name,
        middle_name: form.middle_name,
        last_name: form.last_name,
        suffix: form.suffix,
        no_middle_name: form.no_middle_name,
        address: fullAddress,
        zip_code: location.zip_code,
        street_address: location.street.trim(),
        region_code: location.region_code,
        region_name: location.region_name,
        province_code:
          location.province_code === 'DIRECT' ? null : location.province_code,
        province_name: location.province_name || null,
        city_muni_code: location.city_muni_code,
        city_muni_name: location.city_muni_name,
        barangay_code: location.barangay_code,
        barangay_name: location.barangay_name,
        birthday: form.birthday,
        birthplace: form.birthplace,
        identity_document_type: form.identity_document_type,
        identity_document_number: form.identity_document_number,
        identity_confirmation: identityConfirmation,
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
        id: data.reseller.id,
        full_name: data.reseller.full_name,
        username: form.username.toLowerCase(),
        address: fullAddress,
        birthday: form.birthday,
        package: data.package || null,
      })
      setSmsStatus(null)
      setSmsPromptOpen(true)
    }
    setFormLoading(false)
  }

  const sendWelcomeSms = async () => {
    if (!successData) return
    setSmsSending(true)
    const res = await fetch('/api/city/resellers/send-welcome-sms', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        reseller_id: successData.id,
      }),
    })
    const data = await res.json()
    setSmsSending(false)
    setSmsPromptOpen(false)
    setSmsStatus(
      res.ok
        ? {
            type: 'success',
            message: data.message || 'A one-time password setup link was sent by SMS.',
          }
        : { type: 'error', message: data.error || 'SMS could not be sent.' },
    )
  }

  const filteredPins = pins.filter(
    (p) =>
      !pinSearch.trim() ||
      p.pin_code.toLowerCase().includes(pinSearch.toLowerCase()) ||
      p.package?.name.toLowerCase().includes(pinSearch.toLowerCase()),
  )

  return (
    <div className="max-w-2xl mx-auto">
      {/* Header */}
      <div className="mb-6">
        <button
          onClick={() => router.push('/dashboard/admin/resellers')}
          className="text-xs text-gray-400 hover:text-[#0D1B3E] transition-colors mb-3 flex items-center gap-1"
        >
          ← Back to Resellers
        </button>
        <h1 className="text-xl font-semibold text-[#0D1B3E]">
          Register Reseller
        </h1>
        <p className="text-sm text-gray-400 mt-0.5">
          Register a new reseller directly as admin
        </p>
      </div>

      {/* Progress */}
      <div className="flex items-center gap-2 mb-8">
        {['PIN', 'Location', 'Referral & Slot', 'Details'].map((label, i) => (
          <div key={label} className="flex items-center gap-2 flex-1">
            <div
              className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0 ${
                step > i + 1
                  ? 'bg-[#1a7a4a] text-white'
                  : step === i + 1
                    ? 'bg-[#C9A84C] text-[#0D1B3E]'
                    : 'bg-[#F0F2F8] text-gray-400'
              }`}
            >
              {step > i + 1 ? '✓' : i + 1}
            </div>
            <span
              className={`text-xs font-medium ${step === i + 1 ? 'text-[#0D1B3E]' : 'text-gray-400'}`}
            >
              {label}
            </span>
            {i < 3 && <div className="flex-1 h-px bg-[#010521]/10" />}
          </div>
        ))}
      </div>

      <div className="bg-white rounded-2xl border border-[#0D1B3E]/8 p-6">
        {/* ══ STEP 1: PIN ══ */}
        {step === 1 && (
          <div className="flex flex-col gap-4">
            <div>
              <h3 className="text-sm font-semibold text-[#0D1B3E] mb-1">
                Select PIN
              </h3>
              <p className="text-xs text-gray-400">
                Select an unused PIN from your generated PINs.
              </p>
            </div>

            <div className="relative">
              <input
                ref={pinInputRef}
                value={pinSearch}
                onChange={(e) => setPinSearch(e.target.value)}
                placeholder="Search PIN code or package..."
                className="w-full bg-[#F0F2F8] border border-[#0D1B3E]/15 rounded-lg px-3 py-2.5 text-sm text-[#0D1B3E] outline-none focus:border-[#C9A84C] placeholder:text-gray-400"
              />
            </div>

            {pinError && (
              <div className="bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                <p className="text-red-500 text-xs">{pinError}</p>
              </div>
            )}

            {pinsLoading ? (
              <div className="text-center py-6">
                <div className="w-5 h-5 border-2 border-[#C9A84C] border-t-transparent rounded-full animate-spin mx-auto" />
              </div>
            ) : filteredPins.length === 0 ? (
              <div className="text-center py-6 bg-[#F0F2F8] rounded-xl">
                <p className="text-xs text-gray-400 mb-2">
                  No unused PINs available
                </p>
                <a
                  href="/dashboard/admin/pins"
                  className="text-xs text-[#C9A84C] hover:underline"
                >
                  Generate PINs first →
                </a>
              </div>
            ) : (
              <div className="max-h-64 overflow-y-auto border border-[#0D1B3E]/8 rounded-xl">
                {filteredPins.map((pin) => (
                  <div
                    key={pin.id}
                    onClick={() => {
                      setPinData(pin)
                      setPinError('')
                    }}
                    className={`px-4 py-3 border-b border-[#0D1B3E]/5 last:border-0 cursor-pointer hover:bg-[#F0F2F8] transition-colors ${pinData?.id === pin.id ? 'bg-[#fef9ee] border-l-2 border-l-[#C9A84C]' : ''}`}
                  >
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-xs font-mono font-semibold text-[#0D1B3E]">
                          {pin.pin_code}
                        </p>
                        <p className="text-[10px] text-gray-400">
                          {pin.package?.name} · ₱
                          {Number(pin.package?.price || 0).toLocaleString()}
                        </p>
                      </div>
                      {pinData?.id === pin.id && (
                        <span className="text-[#C9A84C] text-xs font-bold">
                          ✓ Selected
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {pinData && (
              <div className="bg-[#e8f7ef] border border-[#1a7a4a]/30 rounded-lg px-4 py-3">
                <p className="text-xs text-[#1a7a4a] font-semibold">
                  ✓ PIN selected: {pinData.pin_code}
                </p>
                <p className="text-xs text-gray-400 mt-0.5">
                  Package: {pinData.package?.name} · ₱
                  {Number(pinData.package?.price || 0).toLocaleString()}
                </p>
              </div>
            )}

            <button
              onClick={() => {
                if (!pinData) {
                  setPinError('Please select a PIN.')
                  return
                }
                setStep(2)
              }}
              disabled={!pinData}
              className="w-full bg-[#C9A84C] text-[#0D1B3E] font-semibold text-sm rounded-lg py-3 hover:bg-[#E8C96A] disabled:opacity-60 transition-colors"
            >
              Continue →
            </button>
          </div>
        )}

        {/* ══ STEP 2: LOCATION ══ */}
        {step === 2 && (
          <div className="flex flex-col gap-4">
            <div className="bg-[#e8f7ef] border border-[#1a7a4a]/30 rounded-lg px-4 py-3">
              <p className="text-xs text-[#1a7a4a] font-semibold">
                ✓ PIN: {pinData?.pin_code} · {pinData?.package?.name}
              </p>
            </div>

            <div>
              <h3 className="text-sm font-semibold text-[#0D1B3E] mb-1">
                Reseller Location
              </h3>
              <p className="text-xs text-gray-400">
                Select the reseller&apos;s location in the Philippines.
              </p>
            </div>

            {/* Region */}
            <div>
              <label className="block text-xs text-gray-400 mb-1">
                Region <span className="text-[#C9A84C]">*</span>
              </label>
              <select
                value={location.region_code}
                onChange={(e) => {
                  const opt = regions.find((r) => r.code === e.target.value)
                  setLocation((l) => ({
                    ...l,
                    region_code: e.target.value,
                    region_name: opt?.name || '',
                  }))
                }}
                className="w-full bg-[#F0F2F8] border border-[#0D1B3E]/15 rounded-lg px-3 py-2 text-sm text-[#0D1B3E] outline-none focus:border-[#C9A84C]"
              >
                <option value="">Select region...</option>
                {regions.map((r) => (
                  <option key={r.code} value={r.code}>
                    {r.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Province — hidden for regions with no provinces like NCR */}
            {provinces.length > 0 && (
              <div>
                <label className="block text-xs text-gray-400 mb-1">
                  Province <span className="text-[#C9A84C]">*</span>
                </label>
                <select
                  value={location.province_code}
                  disabled={!location.region_code || loadingProv}
                  onChange={(e) => {
                    const opt = provinces.find((p) => p.code === e.target.value)
                    setLocation((l) => ({
                      ...l,
                      province_code: e.target.value,
                      province_name: opt?.name || '',
                    }))
                  }}
                  className="w-full bg-[#F0F2F8] border border-[#0D1B3E]/15 rounded-lg px-3 py-2 text-sm text-[#0D1B3E] outline-none focus:border-[#C9A84C] disabled:opacity-50"
                >
                  <option value="">
                    {loadingProv ? 'Loading...' : 'Select province...'}
                  </option>
                  {provinces.map((p) => (
                    <option key={p.code} value={p.code}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* City/Municipality */}
            <div>
              <label className="block text-xs text-gray-400 mb-1">
                City / Municipality <span className="text-[#C9A84C]">*</span>
              </label>
              <select
                value={location.city_muni_code}
                disabled={!location.province_code || loadingCity}
                onChange={(e) => {
                  const opt = cityMunis.find((c) => c.code === e.target.value)
                  setLocation((l) => ({
                    ...l,
                    city_muni_code: e.target.value,
                    city_muni_name: opt?.name || '',
                  }))
                }}
                className="w-full bg-[#F0F2F8] border border-[#0D1B3E]/15 rounded-lg px-3 py-2 text-sm text-[#0D1B3E] outline-none focus:border-[#C9A84C] disabled:opacity-50"
              >
                <option value="">
                  {loadingCity ? 'Loading...' : 'Select city/municipality...'}
                </option>
                {cityMunis.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Official barangay — controlled by selected city/municipality */}
            <div>
              <label className="block text-xs text-gray-400 mb-1">
                Barangay <span className="text-[#C9A84C]">*</span>
              </label>
              <select
                value={location.barangay_code}
                disabled={!location.city_muni_code || loadingBarangays}
                onChange={(e) => {
                  const selected = barangays.find(
                    (b) => b.code === e.target.value,
                  )
                  setLocation((l) => ({
                    ...l,
                    barangay_code: e.target.value,
                    barangay_name: selected?.name || '',
                  }))
                }}
                className="w-full bg-[#F0F2F8] border border-[#0D1B3E]/15 rounded-lg px-3 py-2 text-sm text-[#0D1B3E] outline-none focus:border-[#C9A84C] disabled:opacity-50"
              >
                <option value="">
                  {loadingBarangays
                    ? 'Loading barangays...'
                    : 'Select barangay...'}
                </option>
                {barangays.map((b) => (
                  <option key={b.code} value={b.code}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Detailed address and official ZIP */}
            <div className="grid grid-cols-1 sm:grid-cols-[1fr_140px] gap-3">
              <div>
                <label className="block text-xs text-gray-400 mb-1">
                  House No. / Street / Purok / Subdivision{' '}
                  <span className="text-[#C9A84C]">*</span>
                </label>
                <input
                  value={location.street}
                  required
                  onChange={(e) =>
                    setLocation((l) => ({ ...l, street: e.target.value }))
                  }
                  placeholder="e.g. Blk 2 Lot 5, Rizal St."
                  className="w-full bg-[#F0F2F8] border border-[#0D1B3E]/15 rounded-lg px-3 py-2 text-sm text-[#0D1B3E] outline-none focus:border-[#C9A84C]"
                />
              </div>
              <div>
                <label className="block text-xs text-gray-400 mb-1">
                  ZIP Code <span className="text-[#C9A84C]">*</span>
                </label>
                <input
                  value={location.zip_code}
                  required
                  inputMode="numeric"
                  maxLength={4}
                  onChange={(e) =>
                    setLocation((l) => ({
                      ...l,
                      zip_code: e.target.value.replace(/\D/g, '').slice(0, 4),
                    }))
                  }
                  placeholder="e.g. 6529"
                  className="w-full bg-[#F0F2F8] border border-[#0D1B3E]/15 rounded-lg px-3 py-2 text-sm text-[#0D1B3E] outline-none focus:border-[#C9A84C]"
                />
                <p className="mt-1 text-[10px] text-gray-400">
                  Official 4-digit ZIP
                </p>
              </div>
            </div>

            {/* Preview */}
            {location.city_muni_name && (
              <div className="bg-[#e8f7ef] border border-[#1a7a4a]/30 rounded-lg px-3 py-2">
                <p className="text-[10px] text-gray-400 mb-0.5">
                  Address preview
                </p>
                <p className="text-xs text-[#1a7a4a] font-medium">
                  {fullAddress}
                </p>
              </div>
            )}

            <div className="flex gap-2">
              <button
                onClick={() => setStep(1)}
                className="flex-1 bg-[#F0F2F8] text-[#0D1B3E] text-sm rounded-lg py-2.5 hover:bg-[#e4e7f0]"
              >
                ← Back
              </button>
              <button
                onClick={() => {
                  if (
                    !location.city_muni_name ||
                    !location.barangay_code ||
                    !location.street.trim() ||
                    !/^\d{4}$/.test(location.zip_code)
                  )
                    return
                  setStep(3)
                }}
                disabled={
                  !location.city_muni_name ||
                  !location.barangay_code ||
                  !location.street.trim() ||
                  !/^\d{4}$/.test(location.zip_code)
                }
                className="flex-1 bg-[#C9A84C] text-[#0D1B3E] font-semibold text-sm rounded-lg py-2.5 hover:bg-[#E8C96A] disabled:opacity-60"
              >
                Continue →
              </button>
            </div>
          </div>
        )}

        {/* ══ STEP 3: REFERRAL & SLOT ══ */}
        {step === 3 && (
          <div className="flex flex-col gap-4">
            <div className="bg-[#e8f7ef] border border-[#1a7a4a]/30 rounded-lg px-4 py-3">
              <p className="text-xs text-[#1a7a4a] font-semibold">
                ✓ PIN: {pinData?.pin_code} · {pinData?.package?.name}
              </p>
              <p className="text-xs text-gray-400 mt-0.5">📍 {fullAddress}</p>
            </div>

            <div>
              <label className="block text-xs text-gray-400 mb-1.5">
                Referrer&apos;s username <span className="text-[#C9A84C]">*</span>
              </label>
              <div className="flex gap-2">
                <input
                  value={referralInput}
                  onChange={(e) => {
                    setReferralInput(e.target.value.toLowerCase())
                    setReferralError('')
                    setReferralData(null)
                    setAvailableSlots([])
                    setSlotSearch('')
                  }}
                  onKeyDown={(e) => e.key === 'Enter' && verifyReferral()}
                  placeholder="Enter referrer's username"
                  className="flex-1 bg-[#F0F2F8] border border-[#0D1B3E]/15 rounded-lg px-3 py-2 text-sm text-[#0D1B3E] outline-none focus:border-[#C9A84C]"
                />
                <button
                  onClick={verifyReferral}
                  disabled={referralLoading || !referralInput.trim()}
                  className="bg-[#010521] text-white text-xs font-medium rounded-lg px-4 hover:bg-[#1A2F5E] disabled:opacity-60"
                >
                  {referralLoading ? '...' : 'Verify'}
                </button>
              </div>
              {referralError && (
                <div className="mt-2 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                  <p className="text-red-500 text-xs">{referralError}</p>
                </div>
              )}
            </div>

            {referralData && (
              <div className="flex flex-col gap-3">
                <div className="bg-[#F0F2F8] rounded-lg px-4 py-3 flex items-center gap-3">
                  <div className="w-9 h-9 rounded-full bg-[#C9A84C]/20 border border-[#C9A84C]/40 flex items-center justify-center flex-shrink-0">
                    <span className="text-[#C9A84C] font-bold text-sm">
                      {referralData.is_hiroma_node
                        ? 'H'
                        : referralData.full_name.charAt(0)}
                    </span>
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-[#0D1B3E]">
                      {referralData.full_name}
                    </p>
                    <p className="text-xs text-gray-400">
                      @{referralData.username} ·{' '}
                      {referralData.is_hiroma_node
                        ? 'Top node'
                        : `Package: ${referralData.package}`}
                    </p>
                    {referralData.daily_cap_reached && (
                      <p className="text-xs text-[#9a6f1e] mt-0.5">
                        ⚠️ Daily cap reached — overflow to Hiroma
                      </p>
                    )}
                  </div>
                </div>

                <div>
                  <p className="text-xs font-medium text-[#0D1B3E] mb-1.5">
                    Search available slots
                    {slotsLoading && (
                      <span className="text-gray-400 font-normal ml-1">
                        — loading...
                      </span>
                    )}
                    {!slotsLoading && availableSlots.length > 0 && (
                      <span className="text-gray-400 font-normal ml-1">
                        — {availableSlots.length} found
                      </span>
                    )}
                  </p>
                  <div className="relative slot-dropdown-container">
                    <input
                      value={slotSearch}
                      onChange={(e) => {
                        setSlotSearch(e.target.value)
                        setSlotDropdownOpen(true)
                      }}
                      onFocus={() => setSlotDropdownOpen(true)}
                      placeholder="Type name or username..."
                      className="w-full bg-[#F0F2F8] border border-[#0D1B3E]/15 rounded-lg px-3 py-2 text-sm text-[#0D1B3E] outline-none focus:border-[#C9A84C] placeholder:text-gray-400"
                    />
                    {slotDropdownOpen &&
                      !slotsLoading &&
                      availableSlots.length > 0 && (
                        <div className="absolute top-full left-0 right-0 z-50 bg-white border border-[#0D1B3E]/15 rounded-lg shadow-lg mt-1 max-h-48 overflow-y-auto">
                          {availableSlots
                            .filter(
                              (s) =>
                                !slotSearch.trim() ||
                                s.full_name
                                  .toLowerCase()
                                  .includes(slotSearch.toLowerCase()) ||
                                s.username
                                  .toLowerCase()
                                  .includes(slotSearch.toLowerCase()),
                            )
                            .map((slot) => (
                              <div
                                key={slot.node_id}
                                className="px-3 py-2 border-b border-[#0D1B3E]/5 last:border-0 hover:bg-[#F0F2F8]"
                              >
                                <p className="text-xs font-medium text-[#0D1B3E]">
                                  {slot.full_name}
                                </p>
                                <p className="text-[10px] text-gray-400 mb-1">
                                  @{slot.username} · {slot.package}
                                </p>
                                <div className="flex gap-1.5">
                                  {slot.left_open && (
                                    <button
                                      onClick={() => {
                                        setSelectedSlot({
                                          parent_node_id: slot.node_id,
                                          position: 'left',
                                          parent_username: slot.username,
                                        })
                                        setSlotSearch(
                                          `${slot.full_name} (@${slot.username}) — Left`,
                                        )
                                        setSlotDropdownOpen(false)
                                      }}
                                      className="text-[10px] bg-[#010521] text-white px-2.5 py-1 rounded-full hover:bg-[#1A2F5E]"
                                    >
                                      ← Left
                                    </button>
                                  )}
                                  {slot.right_open && (
                                    <button
                                      onClick={() => {
                                        setSelectedSlot({
                                          parent_node_id: slot.node_id,
                                          position: 'right',
                                          parent_username: slot.username,
                                        })
                                        setSlotSearch(
                                          `${slot.full_name} (@${slot.username}) — Right`,
                                        )
                                        setSlotDropdownOpen(false)
                                      }}
                                      className="text-[10px] bg-[#C9A84C] text-[#0D1B3E] px-2.5 py-1 rounded-full hover:bg-[#E8C96A]"
                                    >
                                      Right →
                                    </button>
                                  )}
                                </div>
                              </div>
                            ))}
                          {availableSlots.filter(
                            (s) =>
                              !slotSearch.trim() ||
                              s.full_name
                                .toLowerCase()
                                .includes(slotSearch.toLowerCase()) ||
                              s.username
                                .toLowerCase()
                                .includes(slotSearch.toLowerCase()),
                          ).length === 0 && (
                            <p className="text-xs text-gray-400 px-3 py-2">
                              No matching slots found.
                            </p>
                          )}
                        </div>
                      )}
                  </div>
                  {selectedSlot && (
                    <div className="bg-[#e8f7ef] border border-[#1a7a4a]/30 rounded-lg px-3 py-2 mt-2">
                      <p className="text-xs text-[#1a7a4a] font-semibold">
                        ✓ Placement: {selectedSlot.position} leg under @
                        {selectedSlot.parent_username}
                      </p>
                    </div>
                  )}
                </div>
              </div>
            )}

            <div className="flex gap-2 mt-2">
              <button
                onClick={() => setStep(2)}
                className="flex-1 bg-[#F0F2F8] text-[#0D1B3E] text-sm rounded-lg py-2.5 hover:bg-[#e4e7f0]"
              >
                ← Back
              </button>
              <button
                onClick={() => {
                  if (!selectedSlot) {
                    setReferralError('Please select a placement slot.')
                    return
                  }
                  setReferralError('')
                  setStep(4)
                }}
                disabled={!selectedSlot}
                className="flex-1 bg-[#C9A84C] text-[#0D1B3E] font-semibold text-sm rounded-lg py-2.5 hover:bg-[#E8C96A] disabled:opacity-60"
              >
                Continue →
              </button>
            </div>
          </div>
        )}

        {/* ══ STEP 4: DETAILS ══ */}
        {step === 4 && (
          <div className="flex flex-col gap-4">
            <div className="bg-[#e8f7ef] border border-[#1a7a4a]/30 rounded-lg px-4 py-3">
              <p className="text-xs text-[#1a7a4a] font-semibold mb-1">
                ✓ All confirmed
              </p>
              <p className="text-xs text-gray-500">
                PIN: <strong>{pinData?.pin_code}</strong> ·{' '}
                {pinData?.package?.name}
              </p>
              <p className="text-xs text-gray-500 mt-0.5">📍 {fullAddress}</p>
              <p className="text-xs text-gray-500 mt-0.5">
                Referrer: <strong>@{referralData?.username}</strong> ·{' '}
                <strong>{selectedSlot?.position}</strong> leg under{' '}
                <strong>@{selectedSlot?.parent_username}</strong>
              </p>
            </div>

            <div>
              <LegalNameFields
                value={form}
                onChange={(legalName) => {
                  const fullName = buildPersonName({
                    firstName: legalName.first_name,
                    middleName: legalName.no_middle_name
                      ? ''
                      : legalName.middle_name,
                    lastName: legalName.last_name,
                    suffix: legalName.suffix,
                  })
                  setForm((current) => ({
                    ...current,
                    ...legalName,
                    full_name: fullName,
                    username: '',
                    password: '',
                    confirmPassword: '',
                  }))
                  setNameCapInfo(null)
                }}
                onBlur={() =>
                  checkNameCap(form.full_name, form.birthday, form.birthplace)
                }
              />
              {nameCapInfo?.ready && (
                <p
                  className={`text-xs mt-1 ${nameCapInfo.remaining_after_registration === 0 ? 'text-[#9a6f1e]' : 'text-gray-500'}`}
                >
                  {nameCapInfo.first_account
                    ? 'First account'
                    : 'Existing member'}{' '}
                  · Account {nameCapInfo.account_number} of {nameCapInfo.max} ·{' '}
                  {nameCapInfo.remaining_after_registration} slots remaining
                  after registration
                </p>
              )}
              {nameCapInfo?.error && (
                <p className="text-xs text-red-500 mt-1">{nameCapInfo.error}</p>
              )}
            </div>

            <div>
              <label className="block text-xs text-gray-400 mb-1">
                Username <span className="text-[#C9A84C]">*</span>
              </label>
              <input
                value={form.username}
                readOnly
                placeholder="Generated after entering birth details"
                className="w-full bg-gray-100 border border-[#0D1B3E]/15 rounded-lg px-3 py-2 text-sm font-medium text-[#0D1B3E] outline-none cursor-not-allowed"
              />
              <p className="text-[11px] text-gray-400 mt-1">
                Automatically generated and cannot be edited.
              </p>
            </div>

            <div>
              <label className="block text-xs text-gray-400 mb-1">
                Mobile <span className="text-[#C9A84C]">*</span>
              </label>
              <input
                value={form.mobile}
                onChange={(e) => setForm({ ...form, mobile: e.target.value })}
                placeholder="+63 9XX XXX XXXX"
                className="w-full bg-[#F0F2F8] border border-[#0D1B3E]/15 rounded-lg px-3 py-2 text-sm outline-none focus:border-[#C9A84C]"
              />
            </div>

            <div>
              <label className="block text-xs text-gray-400 mb-1">
                Email address <span className="text-[#C9A84C]">*</span>
              </label>
              <input
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                placeholder="e.g. juan@email.com"
                className="w-full bg-[#F0F2F8] border border-[#0D1B3E]/15 rounded-lg px-3 py-2 text-sm outline-none focus:border-[#C9A84C]"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-gray-400 mb-1">
                  Date of Birth <span className="text-[#C9A84C]">*</span>
                </label>
                <input
                  type="date"
                  value={form.birthday}
                  onChange={(e) => {
                    setForm({
                      ...form,
                      birthday: e.target.value,
                      username: '',
                    })
                    setNameCapInfo(null)
                  }}
                  onBlur={(e) =>
                    checkNameCap(
                      form.full_name,
                      e.target.value,
                      form.birthplace,
                    )
                  }
                  className="w-full bg-[#F0F2F8] border border-[#0D1B3E]/15 rounded-lg px-3 py-2 text-sm outline-none focus:border-[#C9A84C]"
                />
              </div>
              <div>
                <label className="block text-xs text-gray-400 mb-1">
                  Place of Birth <span className="text-[#C9A84C]">*</span>
                </label>
                <input
                  type="text"
                  value={form.birthplace}
                  onChange={(e) => {
                    setForm({
                      ...form,
                      birthplace: e.target.value,
                      username: '',
                    })
                    setNameCapInfo(null)
                  }}
                  onBlur={(e) =>
                    checkNameCap(form.full_name, form.birthday, e.target.value)
                  }
                  placeholder="e.g. Cebu City"
                  className="w-full bg-[#F0F2F8] border border-[#0D1B3E]/15 rounded-lg px-3 py-2 text-sm outline-none focus:border-[#C9A84C]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs text-gray-400 mb-1">
                  Valid ID <span className="text-[#C9A84C]">*</span>
                </label>
                <select
                  value={form.identity_document_type}
                  onChange={(e) => {
                    setForm({
                      ...form,
                      identity_document_type: e.target.value,
                      username: '',
                    })
                    setNameCapInfo(null)
                  }}
                  onBlur={() =>
                    checkNameCap(form.full_name, form.birthday, form.birthplace)
                  }
                  className="w-full bg-[#F0F2F8] border border-[#0D1B3E]/15 rounded-lg px-3 py-2 text-sm outline-none focus:border-[#C9A84C]"
                >
                  <option value="">Select valid ID</option>
                  {[
                    'National ID',
                    'Passport',
                    'Driver’s License',
                    'TIN ID',
                    'UMID',
                    'PhilHealth ID',
                    'Voter’s ID',
                    'Postal ID',
                    'PRC ID',
                  ].map((type) => (
                    <option key={type} value={type}>
                      {type}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs text-gray-400 mb-1">
                  ID number <span className="text-[#C9A84C]">*</span>
                </label>
                <input
                  value={form.identity_document_number}
                  onChange={(e) => {
                    setForm({
                      ...form,
                      identity_document_number: e.target.value,
                      username: '',
                    })
                    setNameCapInfo(null)
                  }}
                  onBlur={() =>
                    checkNameCap(form.full_name, form.birthday, form.birthplace)
                  }
                  placeholder="Enter ID number"
                  className="w-full bg-[#F0F2F8] border border-[#0D1B3E]/15 rounded-lg px-3 py-2 text-sm outline-none focus:border-[#C9A84C]"
                />
                <p className="text-[11px] text-gray-400 mt-1">
                  Used only to match the member securely; the number is not
                  stored in plain text.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-gray-400 mb-1">
                  Temporary password <span className="text-[#C9A84C]">*</span>
                </label>
                <input
                  type="text"
                  value={form.password}
                  readOnly
                  placeholder="Generated after identity details"
                  className="w-full bg-gray-100 border border-[#0D1B3E]/15 rounded-lg px-3 py-2 text-sm font-medium text-[#0D1B3E] outline-none cursor-not-allowed"
                />
              </div>
              <div>
                <label className="block text-xs text-gray-400 mb-1">
                  Confirm temporary password{' '}
                  <span className="text-[#C9A84C]">*</span>
                </label>
                <input
                  type="text"
                  value={form.confirmPassword}
                  readOnly
                  placeholder="Generated automatically"
                  className={`w-full bg-[#F0F2F8] border rounded-lg px-3 py-2 text-sm outline-none ${form.confirmPassword && form.password !== form.confirmPassword ? 'border-red-400' : 'border-[#0D1B3E]/15 focus:border-[#C9A84C]'}`}
                />
              </div>
            </div>

            {/* Terms & Conditions */}
            <p className="text-[11px] text-gray-400 -mt-2">
              Generated from the member&apos;s name initials plus six random digits.
              It is required to create the account, but it is never sent in the welcome SMS.
            </p>
            <div className="bg-[#fef9ee] border border-[#C9A84C]/30 rounded-lg p-3">
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={agreedToTerms}
                  onChange={(e) => setAgreedToTerms(e.target.checked)}
                  className="mt-0.5 flex-shrink-0"
                />
                <span className="text-xs text-gray-600 leading-relaxed">
                  By clicking this, I confirm that all information provided is
                  accurate and truthful. I understand that providing false
                  information may result in account termination. I agree to the{' '}
                  <span className="text-[#C9A84C] font-semibold">
                    Terms and Conditions
                  </span>{' '}
                  of Hiroma.
                </span>
              </label>
            </div>

            {formError && (
              <div className="bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                <p className="text-red-500 text-xs">{formError}</p>
              </div>
            )}

            <div className="flex gap-2 pt-1">
              <button
                onClick={() => {
                  setStep(3)
                  setFormError('')
                }}
                className="flex-1 bg-[#F0F2F8] text-[#0D1B3E] text-sm rounded-lg py-2.5 hover:bg-[#e4e7f0]"
              >
                ← Back
              </button>
              <button
                onClick={handleRegister}
                disabled={
                  formLoading ||
                  !form.username ||
                  (form.confirmPassword.length > 0 &&
                    form.password !== form.confirmPassword)
                }
                className="flex-1 bg-[#C9A84C] text-[#0D1B3E] font-semibold text-sm rounded-lg py-2.5 hover:bg-[#E8C96A] disabled:opacity-60"
              >
                {formLoading ? 'Registering...' : 'Register Reseller ✓'}
              </button>
            </div>
          </div>
        )}
      </div>

      {identityPromptOpen && nameCapInfo && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 px-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl">
            <p className="text-xs font-semibold uppercase tracking-wide text-[#C9A84C]">
              Possible duplicate
            </p>
            <h3 className="mt-1 text-lg font-bold text-[#0D1B3E]">
              Is this the same person?
            </h3>
            <p className="mt-2 text-sm text-gray-500">
              The system found {nameCapInfo.matching_usernames?.length || 1}{' '}
              account(s), including inactive or suspended, with matching identity details.
            </p>
            <p className="mt-3 text-xs text-gray-500">
              Existing account
              {(nameCapInfo.matching_usernames?.length || 0) === 1
                ? ''
                : 's'}:{' '}
              <span className="font-mono text-[#0D1B3E]">
                {nameCapInfo.matching_usernames
                  ?.map((username) => `@${username}`)
                  .join(', ')}
              </span>
            </p>
            <p className="mt-3 text-xs text-gray-400">
              Verify the presented valid ID before confirming. No password, PIN,
              or ID number is shown here.
            </p>
            <div className="mt-5 flex gap-2">
              <button
                onClick={() => {
                  setIdentityPromptOpen(false);
                  setIdentityConfirmation(null);
                  setFormError('Verify the applicant identity before continuing. A different ID does not reset the seven-account limit.');
                }}
                className="flex-1 rounded-xl bg-[#F0F2F8] py-3 text-sm font-semibold text-[#0D1B3E]"
              >
                Cancel and verify identity
              </button>
              <button
                onClick={() => {
                  setIdentityConfirmation('same')
                  setIdentityPromptOpen(false)
                  checkNameCap(
                    form.full_name,
                    form.birthday,
                    form.birthplace,
                    'same',
                  )
                }}
                className="flex-1 rounded-xl bg-[#C9A84C] py-3 text-sm font-bold text-[#0D1B3E]"
              >
                Yes, same person
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Optional welcome SMS confirmation */}
      {successData && smsPromptOpen && (
        <div className="fixed inset-0 bg-black/60 z-[60] flex items-center justify-center px-4">
          <div className="bg-white rounded-2xl w-full max-w-sm shadow-2xl p-6">
            <div className="w-12 h-12 rounded-full bg-[#fef9ee] flex items-center justify-center mx-auto text-2xl">
              📱
            </div>
            <h3 className="text-lg font-bold text-[#0D1B3E] text-center mt-3">
              Send a secure setup link?
            </h3>
            <p className="text-sm text-gray-500 text-center mt-2">
              Send the username and a single-use password setup link to the
              reseller&apos;s registered mobile number via SMS?
            </p>
            <div className="flex gap-2 mt-5">
              <button
                onClick={() => {
                  setSmsPromptOpen(false)
                  setSmsStatus({
                    type: 'skipped',
                    message: 'SMS sending was skipped.',
                  })
                }}
                disabled={smsSending}
                className="flex-1 bg-[#F0F2F8] text-[#0D1B3E] font-semibold text-sm rounded-xl py-3 disabled:opacity-60"
              >
                No, skip
              </button>
              <button
                onClick={sendWelcomeSms}
                disabled={smsSending}
                className="flex-1 bg-[#C9A84C] text-[#0D1B3E] font-bold text-sm rounded-xl py-3 disabled:opacity-60"
              >
                {smsSending ? 'Sending...' : 'Yes, send SMS'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Success Modal */}
      {successData && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-start justify-center px-4 overflow-y-auto py-6">
          <div className="bg-white rounded-2xl w-full max-w-md shadow-2xl overflow-hidden my-auto">
            {/* Header */}
            <div className="bg-[#010521] px-6 py-6 text-center relative">
              <div
                className="absolute inset-0 pointer-events-none"
                style={{
                  background:
                    'radial-gradient(ellipse 60% 60% at 50% 100%, rgba(201,168,76,0.12) 0%, transparent 70%)',
                }}
              />
              <div className="w-16 h-16 bg-[#C9A84C]/20 border-2 border-[#C9A84C]/40 rounded-full flex items-center justify-center mx-auto mb-3 relative">
                <svg width="32" height="32" viewBox="0 0 32 32" fill="none">
                  <path
                    d="M6 16L13 23L26 9"
                    stroke="#C9A84C"
                    strokeWidth="3"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </div>
              <p className="text-[#C9A84C] text-[10px] tracking-widest uppercase mb-1 relative">
                Welcome to Hiroma
              </p>
              <h2 className="text-white font-bold text-xl relative">
                Registration Successful! 🎉
              </h2>
              <p className="text-white/60 text-sm mt-2 relative">
                <span className="text-[#C9A84C] font-semibold">
                  {successData.full_name}
                </span>{' '}
                is now an active Hiroma reseller
              </p>
              <p className="text-white/40 text-xs mt-1 relative">
                @{successData.username}
              </p>
            </div>

            <div className="p-5 space-y-4">
              {smsStatus && (
                <div
                  className={`rounded-xl px-4 py-3 text-xs font-medium ${
                    smsStatus.type === 'success'
                      ? 'bg-green-50 border border-green-200 text-green-700'
                      : smsStatus.type === 'error'
                        ? 'bg-red-50 border border-red-200 text-red-600'
                        : 'bg-gray-50 border border-gray-200 text-gray-500'
                  }`}
                >
                  {smsStatus.message}
                </div>
              )}

              {/* Account credentials reminder */}
              <div className="bg-[#e8f7ef] border border-[#1a7a4a]/30 rounded-xl px-4 py-3">
                <p className="text-xs font-semibold text-[#1a7a4a] mb-2">
                  ✓ Account Created Successfully
                </p>
                <div className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-gray-500">Full name</span>
                    <span className="font-medium text-[#0D1B3E]">
                      {successData.full_name}
                    </span>
                  </div>
                  <div className="flex justify-between text-xs">
                    <span className="text-gray-500">Username</span>
                    <span className="font-medium text-[#0D1B3E] font-mono">
                      @{successData.username}
                    </span>
                  </div>
                  <div className="flex justify-between gap-4 text-xs">
                    <span className="text-gray-500 shrink-0">Address</span>
                    <span className="font-medium text-[#0D1B3E] text-right">
                      {successData.address}
                    </span>
                  </div>
                  <div className="flex justify-between text-xs">
                    <span className="text-gray-500">Birth date</span>
                    <span className="font-medium text-[#0D1B3E]">
                      {new Intl.DateTimeFormat('en-PH', {
                        dateStyle: 'long',
                      }).format(new Date(`${successData.birthday}T00:00:00`))}
                    </span>
                  </div>
                  <div className="flex justify-between text-xs">
                    <span className="text-gray-500">Status</span>
                    <span className="text-[#1a7a4a] font-semibold">
                      Active ✓
                    </span>
                  </div>
                </div>
              </div>

              {successData.package && (
                <>
                  {/* Package name + total */}
                  <div className="flex items-center justify-between bg-[#fef9ee] border border-[#C9A84C]/20 rounded-xl px-4 py-3">
                    <div>
                      <p className="text-[10px] text-gray-400 uppercase tracking-wide">
                        Package Availed
                      </p>
                      <p className="text-sm font-bold text-[#0D1B3E]">
                        {successData.package.name}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-[10px] text-gray-400 uppercase tracking-wide">
                        Total Value
                      </p>
                      <p className="text-sm font-bold text-[#C9A84C]">
                        ₱
                        {Number(
                          successData.package.total_price,
                        ).toLocaleString()}
                      </p>
                    </div>
                  </div>

                  {/* Price breakdown */}
                  <div className="bg-[#F0F2F8] rounded-xl px-4 py-3 space-y-2">
                    <p className="text-[10px] text-gray-400 uppercase tracking-wide font-medium mb-2">
                      Price Breakdown
                    </p>
                    <div className="flex justify-between text-xs">
                      <span className="text-gray-500">PIN Price</span>
                      <span className="font-medium text-[#0D1B3E]">
                        ₱
                        {Number(successData.package.pin_price).toLocaleString()}
                      </span>
                    </div>
                    <div className="flex justify-between text-xs">
                      <span className="text-gray-500">
                        Products Value (SRP)
                      </span>
                      <span className="font-medium text-[#0D1B3E]">
                        ₱
                        {Number(
                          successData.package.products_total,
                        ).toLocaleString()}
                      </span>
                    </div>
                    <div className="flex justify-between text-xs pt-2 border-t border-[#0D1B3E]/8 font-semibold">
                      <span className="text-[#0D1B3E]">
                        Total Package Value
                      </span>
                      <span className="text-[#C9A84C]">
                        ₱
                        {Number(
                          successData.package.total_price,
                        ).toLocaleString()}
                      </span>
                    </div>
                  </div>

                  {/* Products list */}
                  {successData.package.products?.length > 0 && (
                    <div>
                      <p className="text-[10px] text-gray-400 uppercase tracking-wide font-medium mb-2">
                        Included Products
                      </p>
                      <div className="space-y-1.5">
                        {successData.package.products.map(
                          (p: any, i: number) => (
                            <div
                              key={i}
                              className="flex items-center justify-between bg-[#F0F2F8] rounded-lg px-3 py-2"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <span
                                  className={`text-[10px] px-1.5 py-0.5 rounded flex-shrink-0 ${p.type === 'physical' ? 'bg-[#eef0f8] text-[#0D1B3E]' : 'bg-[#f0f7ff] text-[#2563eb]'}`}
                                >
                                  {p.type}
                                </span>
                                <div className="min-w-0">
                                  <p className="text-xs font-medium text-[#0D1B3E] truncate">
                                    {p.name}
                                  </p>
                                  <p className="text-[10px] text-gray-400">
                                    SRP: ₱{Number(p.srp).toLocaleString()} ×{' '}
                                    {p.quantity}
                                  </p>
                                </div>
                              </div>
                              <span className="text-xs font-semibold text-[#0D1B3E] ml-2">
                                ₱{Number(p.subtotal).toLocaleString()}
                              </span>
                            </div>
                          ),
                        )}
                      </div>
                    </div>
                  )}
                </>
              )}

              {/* Next steps */}
              <div className="bg-[#F0F2F8] rounded-xl px-4 py-3">
                <p className="text-[10px] text-gray-400 uppercase tracking-wide font-medium mb-2">
                  Next Steps
                </p>
                <div className="space-y-1.5">
                  {[
                    '📱 Share login credentials with the reseller',
                    '🛍️ Hand over the physical products included in the package',
                    '📊 Monitor their progress in the Resellers dashboard',
                  ].map((step, i) => (
                    <p key={i} className="text-xs text-gray-500">
                      {step}
                    </p>
                  ))}
                </div>
              </div>

              <div className="flex gap-2">
                <button
                  onClick={() => {
                    setSuccessData(null)
                    resetForm()
                    fetchPins()
                  }}
                  className="flex-1 bg-[#F0F2F8] text-[#0D1B3E] font-semibold text-sm rounded-xl py-3 hover:bg-[#e4e7f0] transition-colors"
                >
                  Register Another
                </button>
                <button
                  onClick={() => router.push('/dashboard/admin/resellers')}
                  className="flex-1 bg-[#C9A84C] text-[#0D1B3E] font-bold text-sm rounded-xl py-3 hover:bg-[#E8C96A] transition-colors"
                >
                  View Resellers →
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
