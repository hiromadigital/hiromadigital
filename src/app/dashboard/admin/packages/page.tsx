'use client'

import RegistrationScents from '@/app/components/admin/RegistrationScents'
import { useState, useEffect } from 'react'
import Pagination, { PaginationMeta } from '@/app/components/ui/Pagination'

// ============================================================
// TYPES
// ============================================================

interface Product {
  id: string
  name: string
  price: number
  reseller_price: number
  city_price: number
  branch_price: number
  cost_price: number
  is_active: boolean
  binary_eligible: boolean
  type: string
}

interface PackageProduct {
  product_id: string
  quantity: number
  product: { name: string; price: number; reseller_price: number }
}

interface UpgradePath {
  id?: string
  from_package_id: string
  customer_price: number
  pin_price: number
  from_package?: { id: string; name: string }
  products: Array<{ product_id: string; quantity: number; product?: { name: string } }>
}

interface Package {
  single_bottle_starter?: boolean
  branch_registration_pin_reference?: number
  registration_customer_price?: number | null
  registration_product_value?: number | null
  id: string
  name: string
  price: number
  direct_referral_bonus: number
  pairing_bonus_value: number
  point_php_value: number
  point_reset_days: number
  daily_product_pairing_cap: number
  product_binary_cap_enabled: boolean
  direct_referral_cap_enabled: boolean
  daily_referral_cap: number
  binary_pair_cap_enabled: boolean
  daily_binary_pair_cap: number
  is_active: boolean
  created_at: string
  products: PackageProduct[]
  upgrade_paths_to: UpgradePath[]
  _count?: { pins: number }
}

// ============================================================
// PAGE
// ============================================================

export default function PackagesPage() {
  const [packages, setPackages]   = useState<Package[]>([])
  const [page, setPage]           = useState(1)
  const [meta, setMeta]           = useState<PaginationMeta>({ total: 0, page: 1, pageSize: 15, totalPages: 1 })
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch]       = useState('')
  const [products, setProducts]   = useState<Product[]>([])
  const [retirement, setRetirement] = useState<{ active: boolean; registration_package_id: string | null }>({active:false,registration_package_id:null})
  const [showLegacy, setShowLegacy] = useState(false)
  const [loading, setLoading]     = useState(true)
  const [showForm, setShowForm]   = useState(false)
  const [editPkg, setEditPkg]     = useState<Package | null>(null)
  const [form, setForm] = useState({
    name:                      '',
    price:                     '',
      registration_customer_price: '',
      registration_product_value: '',
    direct_referral_bonus:     '',
    pairing_bonus_value:       '',
    point_php_value:           '10',
    point_reset_days:          '90',
    daily_product_pairing_cap: '50',
    product_binary_cap_enabled: true,
    direct_referral_cap_enabled: true,
    daily_referral_cap:        '10',
    binary_pair_cap_enabled:    true,
    daily_binary_pair_cap:      '10',
  })
  const explicitPricing = form.registration_customer_price !== '' || form.registration_product_value !== ''
  const effectivePinPrice = explicitPricing ? Number(form.registration_customer_price) - Number(form.registration_product_value) : parseFloat(form.price)
  const [selectedProducts, setSelectedProducts] = useState<
    { product_id: string; quantity: number }[]
  >([])
  const [upgradePaths, setUpgradePaths] = useState<UpgradePath[]>([])
  const [formLoading, setFormLoading] = useState(false)
  const [formError, setFormError]     = useState('')
  const [formSuccess, setFormSuccess] = useState('')

  const fetchData = () => {
    setLoading(true)
    Promise.all([
      fetch('/api/admin/packages').then((r) => r.json()),
      fetch('/api/admin/products?pageSize=1000').then((r) => r.json()),
    ])
      .then(([pkgData, prodData]) => {
        setPackages(pkgData.packages || [])
        setRetirement(pkgData.retirement || {active:false,registration_package_id:null})
        setProducts(prodData.products?.filter((p: Product) => p) || [])
      })
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    const t = setTimeout(() => setSearch(searchInput), 400)
    return () => clearTimeout(t)
  }, [searchInput])

  useEffect(() => { setPage(1) }, [search])
  useEffect(() => { fetchData() }, [])

  const openCreate = () => {
    setEditPkg(null)
    setForm({
      name:                      '',
      price:                     '',
      registration_customer_price: '',
      registration_product_value: '',
      direct_referral_bonus:     '',
      pairing_bonus_value:       '',
      point_php_value:           '10',
      point_reset_days:          '90',
      daily_product_pairing_cap: '50',
      product_binary_cap_enabled: true,
      direct_referral_cap_enabled: true,
      daily_referral_cap:        '10',
      binary_pair_cap_enabled:    true,
      daily_binary_pair_cap:      '10',
    })
    setSelectedProducts([])
    setUpgradePaths([])
    setFormError('')
    setFormSuccess('')
    setShowForm(true)
  }

  const [choices,setChoices] = useState<string[]>([])
  const [loaded,setLoaded] = useState(false)
  const [legacy,setLegacy] = useState(false)
  const ref = products.find(p=>choices.includes(p.id))
  const srp = Number(ref?.price || 0)
  const retained = Number(ref?.reseller_price || 0)
  const pin = srp-retained
  const scents = products.filter(p => p.is_active && p.binary_eligible && Number(p.price)>Number(p.reseller_price))
  const openEdit = (pkg: Package) => {
    setEditPkg(pkg)
    setLegacy(false)
    const configured = pkg.single_bottle_starter
    setChoices([])
    setLoaded(!configured)
    setForm({
      name:                      pkg.name,
      price:                     String(pkg.price),
      registration_customer_price: pkg.registration_customer_price == null ? '' : String(pkg.registration_customer_price),
      registration_product_value: pkg.registration_product_value == null ? '' : String(pkg.registration_product_value),
      direct_referral_bonus:     String(pkg.direct_referral_bonus),
      pairing_bonus_value:       String(pkg.pairing_bonus_value),
      point_php_value:           String(pkg.point_php_value),
      point_reset_days:          String(pkg.point_reset_days),
      daily_product_pairing_cap: String(pkg.daily_product_pairing_cap || 50),
      product_binary_cap_enabled: pkg.product_binary_cap_enabled !== false,
      direct_referral_cap_enabled: pkg.direct_referral_cap_enabled !== false,
      daily_referral_cap:        String(pkg.daily_referral_cap || 10),
      binary_pair_cap_enabled:    pkg.binary_pair_cap_enabled !== false,
      daily_binary_pair_cap:      String(pkg.daily_binary_pair_cap || 10),
    })
    setSelectedProducts(
      pkg.products.map((p) => ({
        product_id: p.product_id,
        quantity:   p.quantity,
      }))
    )
    setUpgradePaths((pkg.upgrade_paths_to || []).map((path) => ({
      from_package_id: path.from_package_id,
      customer_price: Number(path.customer_price),
      pin_price: Number(path.pin_price),
      products: path.products.map((product) => ({
        product_id: product.product_id,
        quantity: product.quantity,
      })),
    })))
    setFormError('')
    setFormSuccess('')
    setShowForm(true)
  }

  const addProduct    = () => setSelectedProducts([...selectedProducts, { product_id: '', quantity: 1 }])
  const removeProduct = (index: number) => setSelectedProducts(selectedProducts.filter((_, i) => i !== index))
  const updateProduct = (index: number, field: string, value: string | number) => {
    const updated = [...selectedProducts]
    updated[index] = { ...updated[index], [field]: value }
    setSelectedProducts(updated)
  }

  const addUpgradePath = () => setUpgradePaths((currentPaths) => {
    const usedSources = new Set(currentPaths.map((path) => path.from_package_id))
    const nextSource = eligibleUpgradeSources.find((pkg) => !usedSources.has(pkg.id))
    if (!nextSource) return currentPaths
    return [
      ...currentPaths,
      {
        from_package_id: nextSource.id,
        customer_price: 0,
        pin_price: 0,
        products: [{ product_id: '', quantity: 1 }],
      },
    ]
  })
  const updateUpgradePath = (index: number, patch: Partial<UpgradePath>) => {
    setUpgradePaths(upgradePaths.map((path, pathIndex) => pathIndex === index ? { ...path, ...patch } : path))
  }
  const updateUpgradeProduct = (pathIndex: number, productIndex: number, field: 'product_id' | 'quantity', value: string | number) => {
    const path = upgradePaths[pathIndex]
    updateUpgradePath(pathIndex, {
      products: path.products.map((product, index) => index === productIndex ? { ...product, [field]: value } : product),
    })
  }

  useEffect(() => {
    if (!showForm || !editPkg || !editPkg.single_bottle_starter) return
    let cancelled = false
    fetch('/api/admin/packages/'+editPkg.id+'/scents',{cache:'no-store'}).then(async res=>{
      if (!res.ok) throw new Error()
      const data = await res.json()
      if (!cancelled) { setChoices(data.options); setLoaded(true) }
    }).catch(()=>{if (!cancelled) setFormError('Could not load scents. Reopen the editor to retry.')})
    return ()=>{cancelled=true}
  },[editPkg,showForm])

  const handleSubmit = async () => {
    if (!editPkg || editPkg.id !== retirement.registration_package_id) { setFormError('Choose the editable registration package.'); return }
    if (formLoading || (!legacy && (!loaded || !retirement.active || !choices.length))) return
    if (legacy && (!form.name || !Number.isFinite(effectivePinPrice) || effectivePinPrice <= 0)) { setFormError('Please fill in all required registration pricing fields.'); return }

    setFormLoading(true)
    setFormError('')
    setFormSuccess('')

    const url    = editPkg ? `/api/admin/packages/${editPkg.id}` : '/api/admin/packages'
    const method = editPkg ? 'PUT' : 'POST'

    try {
    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(legacy ? {
        name:                      form.name.trim(),
        price:                     parseFloat(form.price),
        registration_customer_price: form.registration_customer_price === '' ? null : Number(form.registration_customer_price),
        registration_product_value: form.registration_product_value === '' ? null : Number(form.registration_product_value),
        products:                  selectedProducts.filter((p) => p.product_id),
      } : {mode:'one-bottle',pin,srp,units:1,ids:choices}),
    })

    const data = await res.json()
    if (!res.ok) {
      setFormError(data.error || 'Failed to save package.')
    } else {
      setFormSuccess(editPkg ? 'Package updated!' : 'Package created!')
      fetchData()
      setTimeout(() => { setShowForm(false); setFormSuccess('') }, 1200)
    }
    } catch {
      setFormError('Could not confirm the update. Refresh before trying again.')
    } finally { setFormLoading(false) }
  }

  const handleToggle = async (id: string, current: boolean) => {
    await fetch(`/api/admin/packages/${id}`, {
      method:  'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ is_active: !current }),
    })
    fetchData()
  }

  const eligibleUpgradeSources = editPkg
    ? packages.filter((pkg) =>
        pkg.id !== editPkg.id &&
        Number(pkg.pairing_bonus_value) < Number(form.pairing_bonus_value || 0) &&
        Number(pkg.price) < Number(form.price || 0)
      ).sort((a, b) => Number(a.pairing_bonus_value) - Number(b.pairing_bonus_value))
    : []

  return (
    <div className="max-w-7xl mx-auto">

      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-xl font-semibold text-[#0D1B3E]">Packages</h1>
          <p className="text-sm text-gray-400 mt-0.5">
            Manage the product registration bundle. Legacy tiers are preserved as read-only history.
          </p>
        </div>
        <label className="text-xs"><input type="checkbox" checked={showLegacy} onChange={e=>setShowLegacy(e.target.checked)} /> Show legacy tiers</label>
      </div>

      {!retirement.active && <p role="status" className="mb-4 rounded-lg bg-amber-50 p-3 text-sm">One-bottle pricing is available for preview until migration.</p>}
      {/* Package Cards */}
      {loading ? (
        <div className="flex items-center justify-center py-20">
          <div className="w-6 h-6 border-2 border-[#C9A84C] border-t-transparent rounded-full animate-spin" />
        </div>
      ) : packages.length === 0 ? (
        <div className="bg-white rounded-xl border border-[#0D1B3E]/8 p-12 text-center">
          <p className="text-gray-400 text-sm mb-2">No packages yet</p>
<p className="text-xs text-gray-500">Package tier creation is retired.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 mb-6">
          {packages.filter(pkg=>showLegacy || pkg.id===retirement.registration_package_id || (!retirement.active && pkg.name.trim().toLowerCase()==='starter')).map((pkg) => (
            <div key={pkg.id} className="bg-white rounded-xl border border-[#0D1B3E]/8 overflow-hidden hover:shadow-md transition-shadow">
              {/* Card Header */}
              <div className="bg-[#010521] px-4 py-3 flex items-center justify-between">
                <div>
                  <h3 className="text-white font-semibold text-sm">{pkg.name}</h3>
                  <p className="text-[#C9A84C] text-xs mt-1">City PIN ₱{pkg.registration_customer_price != null ? (Number(pkg.registration_customer_price)-Number(pkg.registration_product_value)).toLocaleString() : Number(pkg.price).toLocaleString()} · Branch transfer ₱0</p>
                </div>
                <span className={`text-xs px-2 py-0.5 rounded-full ${pkg.is_active ? 'bg-[#e8f7ef] text-[#1a7a4a]' : 'bg-[#fdecea] text-[#a03030]'}`}>
                  {pkg.id !== retirement.registration_package_id ? 'Legacy · read-only' : pkg.is_active ? 'Active' : 'Inactive'}
                </span>
              </div>

              {/* Bonus Values */}
              <div className="p-4">
                {pkg.single_bottle_starter ? <p className="text-sm mb-4">₱{Number(pkg.registration_customer_price)} · 1 bottle · Customer’s choice</p> :
                 pkg.products.length > 0 && (
                  <>
                    <p className="text-xs text-gray-400 uppercase tracking-wide mb-2">Included products</p>
                    <div className="flex flex-col gap-1 mb-4">
                      {pkg.products.map((p) => (
                        <div key={p.product_id} className="flex justify-between">
                          <span className="text-xs text-[#0D1B3E]">{p.product.name}</span>
                          <span className="text-xs text-gray-400">x{p.quantity}</span>
                        </div>
                      ))}
                    </div>
                  </>
                )}
                {showLegacy && pkg.upgrade_paths_to?.length > 0 && (
                  <>
                    <p className="mb-2 text-xs uppercase tracking-wide text-gray-400">Historical upgrade options (retired)</p>
                    <div className="mb-4 flex flex-col gap-1.5">
                      {pkg.upgrade_paths_to.map((path) => (
                        <div key={path.from_package_id} className="rounded-lg bg-[#fffaf0] px-2.5 py-2 text-xs">
                          <div className="flex justify-between font-medium text-[#0D1B3E]"><span>{path.from_package?.name} → {pkg.name}</span><span>PIN ₱{Number(path.pin_price).toLocaleString()}</span></div>
                          <div className="mt-0.5 flex justify-between text-[10px] text-gray-500"><span>{path.products.reduce((sum, item) => sum + item.quantity, 0)} products</span><span>Customer ₱{Number(path.customer_price).toLocaleString()}</span></div>
                        </div>
                      ))}
                    </div>
                  </>
                )}

                {/* Actions */}
                <div className="flex gap-2 pt-2 border-t border-[#0D1B3E]/5">
                  {pkg.id===retirement.registration_package_id && <button onClick={() => openEdit(pkg)} className="flex-1 text-xs text-[#C9A84C] font-medium hover:underline">
                    Edit
                  </button>}
                  {pkg.id===retirement.registration_package_id && <button onClick={() => handleToggle(pkg.id, pkg.is_active)}
                    className={`flex-1 text-xs font-medium hover:underline ${pkg.is_active ? 'text-red-400' : 'text-[#1a7a4a]'}`}>
                    {pkg.is_active ? 'Deactivate' : 'Activate'}
                  </button>}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Form Modal */}
      {showForm && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center px-4">
          <div className="bg-white rounded-2xl w-full max-w-xl shadow-2xl overflow-hidden">
            <div className="bg-[#010521] px-6 py-4 flex items-center justify-between">
              <h2 className="text-white font-semibold text-sm">
                Edit Starter
              </h2>
              <button disabled={formLoading} aria-label="Close" onClick={() => setShowForm(false)} className="text-white/50 hover:text-white text-lg cursor-pointer">✕</button>
            </div>

            <div className="p-6 flex flex-col gap-4 max-h-[80vh] overflow-y-auto">

              {editPkg && !editPkg.single_bottle_starter && <div className="flex gap-4 text-sm">
                {[false,true].map(old=><button key={String(old)} disabled={formLoading} aria-pressed={legacy===old}
                  onClick={()=>{setLegacy(old);setFormError('')}} className="pb-1 border-b-2 border-transparent aria-pressed:border-[#C9A84C] aria-pressed:font-semibold">
                  {old?'Current bundle':'One bottle · New'}
                </button>)}
              </div>}
              {!legacy ? <form id="starter" onSubmit={e=>{e.preventDefault();void handleSubmit()}} className="space-y-4 text-sm">
                <div className="grid grid-cols-2 gap-3">
                  <label>City PIN price (₱)
                    <input readOnly value={ref ? pin : "Select a scent"}
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-[#F0F2F8] p-2"/>
                  </label>
                  <label>Required bottles<input readOnly value="1" className="mt-1 w-full rounded-lg border border-slate-200 bg-[#F0F2F8] p-2"/></label>
                </div>
                <dl className="grid grid-cols-[1fr_auto] gap-2 bg-slate-50 p-3 rounded-lg text-xs">
                  <dt>Customer pays</dt><dd>{ref ? "₱"+srp : "—"}</dd>
                  <dt>City keeps for the product</dt><dd>{ref ? '₱'+retained : '—'}</dd>
                  <dt>Branch transfer · No sale</dt><dd>₱0</dd>
                </dl>
                <fieldset>
                  <legend className="font-semibold">Eligible scents</legend>
                  <p className="my-1 text-xs text-slate-500">The customer picks one scent in stock at the registering outlet.</p>
                  <div className="grid grid-cols-2 gap-2 max-h-44 overflow-auto py-2">
                    {scents.map(p=><label key={p.id} className="flex items-center gap-2 text-xs">
                      <input type="checkbox" checked={choices.includes(p.id)} onChange={e=>setChoices(e.target.checked?[...choices,p.id]:choices.filter(id=>id!==p.id))}/>{p.name}
                    </label>)}
                  </div>
                  {!scents.length && <p>No eligible scents available.</p>}
                </fieldset>
                {!retirement.active && <p className="text-xs text-amber-800">Preview only until migration. Current pricing stays active.</p>}
              </form> : <>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <label>Registration total (₱)<input type="number" value={form.registration_customer_price} onChange={e=>setForm({...form,registration_customer_price:e.target.value})} className="mt-1 w-full bg-[#F0F2F8] rounded-lg p-2"/></label>
                <label>City product value (₱)<input type="number" value={form.registration_product_value} onChange={e=>setForm({...form,registration_product_value:e.target.value})} className="mt-1 w-full bg-[#F0F2F8] rounded-lg p-2"/></label>
              </div>
              <div>
                {editPkg && <details><summary className="text-xs cursor-pointer">Scent options</summary><RegistrationScents packageId={editPkg.id} /></details>}
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs text-gray-400">Included products</label>
                    {selectedProducts.length > 0 && (() => {
                      const productTotal = selectedProducts.reduce((sum, sp) => {
                        const prod = products.find((p) => p.id === sp.product_id)
                        return sum + (Number(prod?.price || prod?.reseller_price || 0) * Number(sp.quantity))
                      }, 0)
                      return (
                        <div className="text-right">
                          <p className="text-[10px] text-gray-400">
                            Customer package price: <span className="text-[#0D1B3E] font-medium">₱{(explicitPricing ? Number(form.registration_customer_price) : productTotal).toLocaleString()}</span>
                          </p>
                          <p className="text-[10px] text-gray-400">
                            PIN allocation inside package: <span className="text-[#1a7a4a] font-medium">
                              ₱{(effectivePinPrice || 0).toLocaleString()}
                            </span>
                          </p>
                        </div>
                      )
                    })()}
                  </div>
                  <button onClick={addProduct} className="text-xs text-[#C9A84C] hover:underline font-medium">
                    + Add product
                  </button>
                </div>
                {selectedProducts.length === 0 ? (
                  <p className="text-xs text-gray-400 italic">No products added yet</p>
                ) : (
                  <div className="flex flex-col gap-2">
                    {selectedProducts.map((sp, index) => (
                      <div key={index} className="flex items-center gap-2">
                        <select value={sp.product_id} onChange={(e) => updateProduct(index, 'product_id', e.target.value)}
                          className="flex-1 bg-[#F0F2F8] border border-[#0D1B3E]/15 rounded-lg px-3 py-2 text-sm outline-none focus:border-[#C9A84C]">
                          <option value="">Select product</option>
                          {products.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name} — SRP: ₱{Number(p.price).toLocaleString()}
                            </option>
                          ))}
                        </select>
                        <input type="number" min="1" value={sp.quantity || ''}
                          onChange={(e) => updateProduct(index, 'quantity', parseInt(e.target.value))}
                          className="w-16 bg-[#F0F2F8] border border-[#0D1B3E]/15 rounded-lg px-2 py-2 text-sm outline-none focus:border-[#C9A84C] text-center" />
                        <button onClick={() => removeProduct(index)} className="text-red-400 hover:text-red-600 text-sm">✕</button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              </>}
              {formError && (
                <div className="bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                  <p className="text-red-500 text-xs">{formError}</p>
                </div>
              )}
              {formSuccess && (
                <div className="bg-[#e8f7ef] border border-[#1a7a4a]/30 rounded-lg px-3 py-2">
                  <p className="text-[#1a7a4a] text-xs">{formSuccess}</p>
                </div>
              )}

              <div className="flex gap-2 pt-2">
                <button disabled={formLoading} onClick={() => setShowForm(false)}
                  className="flex-1 bg-[#F0F2F8] text-[#0D1B3E] text-sm rounded-lg py-2.5 hover:bg-[#e4e7f0] transition-colors">
                  Cancel
                </button>
                <button form={legacy ? undefined : 'starter'} type={legacy?'button':'submit'} onClick={legacy?handleSubmit:undefined} disabled={formLoading || (!legacy && (!loaded || !retirement.active || !choices.length))}
                  className="flex-1 bg-[#C9A84C] text-[#0D1B3E] font-semibold text-sm rounded-lg py-2.5 hover:bg-[#E8C96A] transition-colors disabled:opacity-60">
                  {formLoading ? 'Saving...' : editPkg ? 'Update package' : 'Create package'}
                </button>
              </div>

            </div>
          </div>
        </div>
      )}

      <div className="mt-4">
        <Pagination meta={meta} onPageChange={setPage} />
      </div>

    </div>
  )
}
