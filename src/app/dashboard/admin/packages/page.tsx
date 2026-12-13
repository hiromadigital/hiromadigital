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
  const cityProductCost = selectedProducts.length > 0 && selectedProducts.every(sp => products.some(p => p.id === sp.product_id))
    ? selectedProducts.reduce((sum, sp) => { const product = products.find(p => p.id === sp.product_id)!; return sum + (Number(product.city_price) || Number(product.cost_price)) * sp.quantity }, 0)
    : null
  const branchResellerValue = cityProductCost == null ? null : selectedProducts.reduce((sum, sp) => { const p = products.find(p => p.id === sp.product_id)!; return sum + (Number(p.reseller_price) || Number(p.price)) * sp.quantity }, 0)
  const branchProductCost = cityProductCost == null ? null : selectedProducts.reduce((sum, sp) => { const p = products.find(p => p.id === sp.product_id)!; return sum + (Number(p.branch_price) || Number(p.cost_price)) * sp.quantity }, 0)
  const [upgradePaths, setUpgradePaths] = useState<UpgradePath[]>([])
  const [formLoading, setFormLoading] = useState(false)
  const [formError, setFormError]     = useState('')
  const [formSuccess, setFormSuccess] = useState('')

  const fetchData = () => {
    setLoading(true)
    Promise.all([
      fetch('/api/admin/packages').then((r) => r.json()),
      fetch('/api/admin/products').then((r) => r.json()),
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

  const openEdit = (pkg: Package) => {
    setEditPkg(pkg)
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

  const handleSubmit = async () => {
    if (!editPkg || editPkg.id !== retirement.registration_package_id) { setFormError('Choose the editable registration package.'); return }
    if (!form.name || !Number.isFinite(effectivePinPrice) || effectivePinPrice <= 0) { setFormError('Please fill in all required registration pricing fields.'); return }

    setFormLoading(true)
    setFormError('')
    setFormSuccess('')

    const url    = editPkg ? `/api/admin/packages/${editPkg.id}` : '/api/admin/packages'
    const method = editPkg ? 'PUT' : 'POST'

    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name:                      form.name.trim(),
        price:                     parseFloat(form.price),
        registration_customer_price: form.registration_customer_price === '' ? null : Number(form.registration_customer_price),
        registration_product_value: form.registration_product_value === '' ? null : Number(form.registration_product_value),
        products:                  selectedProducts.filter((p) => p.product_id),
      }),
    })

    const data = await res.json()
    if (!res.ok) {
      setFormError(data.error || 'Failed to save package.')
    } else {
      setFormSuccess(editPkg ? 'Package updated!' : 'Package created!')
      fetchData()
      setTimeout(() => { setShowForm(false); setFormSuccess('') }, 1200)
    }
    setFormLoading(false)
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

      {!retirement.active && <p role="status" className="mb-4 rounded-lg bg-amber-50 p-3 text-sm">Starter pricing and included products are editable. Recruitment compensation retirement is pending migration; existing live compensation rules remain in effect until cutover.</p>}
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
                  <p className="text-[#C9A84C] text-xs mt-0.5">
                    Branch registration funding reference: ₱{Number(pkg.branch_registration_pin_reference ?? pkg.price).toLocaleString()}
                  </p>
                  <p className="text-[#e8f7ef] text-xs mt-0.5">Branch internal transfer payment: ₱0</p>
                  {pkg.registration_customer_price != null && <p className="text-[#C9A84C] text-xs mt-0.5">City registration: PHP {Number(pkg.registration_customer_price).toLocaleString()} · City PIN: PHP {(Number(pkg.registration_customer_price) - Number(pkg.registration_product_value)).toLocaleString()}</p>}
                  {pkg.products.length > 0 && (
                    <p className="text-[#e8f7ef] text-xs mt-0.5">
                      Standard / Branch registration price: ₱{pkg.registration_customer_price != null ? Number(pkg.registration_customer_price).toLocaleString() : pkg.products.reduce((s, p) => s + Number(p.product.price || p.product.reseller_price || 0) * p.quantity, 0).toLocaleString()}
                    </p>
                  )}
                </div>
                <span className={`text-xs px-2 py-0.5 rounded-full ${pkg.is_active ? 'bg-[#e8f7ef] text-[#1a7a4a]' : 'bg-[#fdecea] text-[#a03030]'}`}>
                  {pkg.id !== retirement.registration_package_id ? 'Legacy · read-only' : pkg.is_active ? 'Active' : 'Inactive'}
                </span>
              </div>

              {/* Bonus Values */}
              <div className="p-4">
                <p className="mb-4 text-xs text-gray-500">Registration does not award Direct Referral or Package Binary after the approved cutover. Product Binary uses 1 PU left + 1 PU right. Legacy financial values remain in historical records.</p>

                {/* Products */}
                {pkg.products.length > 0 && (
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
          <div className="bg-white rounded-2xl w-full max-w-3xl shadow-2xl overflow-hidden">
            <div className="bg-[#010521] px-6 py-4 flex items-center justify-between">
              <h2 className="text-white font-semibold text-sm">
                {editPkg ? 'Edit package' : 'Create new package'}
              </h2>
              <button onClick={() => setShowForm(false)} className="text-white/50 hover:text-white text-lg cursor-pointer">✕</button>
            </div>

            <div className="p-6 flex flex-col gap-4 max-h-[80vh] overflow-y-auto">

              {/* Package name & price */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-gray-400 mb-1">Package name <span className="text-[#C9A84C]">*</span></label>
                  <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="e.g. Gold, Silver"
                    className="w-full bg-[#F0F2F8] border border-[#0D1B3E]/15 rounded-lg px-3 py-2 text-sm outline-none focus:border-[#C9A84C]" />
                </div>
                <div>
                  {explicitPricing ? (
                    <div className="rounded-lg border border-[#C9A84C]/30 bg-[#fef9ee] p-3 text-xs text-[#0D1B3E] space-y-2" aria-live="polite">
                      <p className="font-semibold">Automatically calculated registration allocations</p>
                      <p>City PIN purchase price: PHP {Number.isFinite(effectivePinPrice) ? effectivePinPrice.toLocaleString() : 'Complete pricing below'}</p>
                      <p>Branch funding reference: {branchResellerValue == null ? 'Select products below' : `PHP ${(Number(form.registration_customer_price) - branchResellerValue).toLocaleString()}`}</p>
                      <p>Branch internal transfer payment: PHP 0</p>
                      <p className="text-gray-500">Calculated from the registration total and product allocations below. The legacy fallback is not used for new PINs under this pricing.</p>
                    </div>
                  ) : <>
                  <label className="block text-xs text-gray-400 mb-1">Legacy funding reference (used without explicit registration pricing) <span className="text-[#C9A84C]">*</span></label>
                  <input readOnly type="number" value={form.price}
                    placeholder="e.g. 2500"
                    className="w-full bg-[#F0F2F8] border border-[#0D1B3E]/15 rounded-lg px-3 py-2 text-sm outline-none focus:border-[#C9A84C]" />
                  <p className="mt-2 text-xs text-gray-500">Branch internal transfer payment is ₱0. This legacy reference is used only without explicit registration pricing. When a total is set below, the Branch funding reference is calculated from that total minus regular reseller product value. It is not a Branch payment.</p>
                  </>}
                </div>
              </div>

              <p className="rounded-lg bg-[#F0F2F8] p-3 text-sm">Recruitment bonuses and package upgrades are retired. Only registration pricing and included products can be edited.</p>

              <fieldset className="rounded-xl border border-[#C9A84C]/40 p-4 space-y-3">
                <legend className="text-sm font-semibold text-[#0D1B3E]">Reseller registration pricing (optional)</legend>
                <p className="text-xs text-gray-500">Leave both blank to retain legacy SRP pricing. The total applies to newly issued City and Branch registration PINs. The discounted product allocation below applies only to franchise City Distributors. Regular orders and existing PINs keep their original pricing.</p>
                <label className="block text-xs">Total reseller registration price — City and Branch (PHP)
                  <input type="number" min="0.01" step="0.01" value={form.registration_customer_price} onChange={e => setForm({ ...form, registration_customer_price: e.target.value })} className="mt-1 w-full rounded-lg border p-2" placeholder="2998" />
                </label>
                <label className="block text-xs">Product allocation retained by City Distributor (PHP)
                  <input type="number" min="0.01" step="0.01" value={form.registration_product_value} onChange={e => setForm({ ...form, registration_product_value: e.target.value })} className="mt-1 w-full rounded-lg border p-2" placeholder="1730" />
                </label>
                {explicitPricing && <div className="text-xs text-[#0D1B3E] space-y-1">
                  <p>City Distributor PIN purchase price: PHP {Number.isFinite(effectivePinPrice) ? effectivePinPrice.toLocaleString() : '—'}</p>
                  <p>City registration gross profit: PHP {cityProductCost == null ? 'Select products to calculate' : (Number(form.registration_product_value) - cityProductCost).toLocaleString()}</p>
                  {branchResellerValue != null && <p>Branch registration funding reference (not a payment): PHP {(Number(form.registration_customer_price) - branchResellerValue).toLocaleString()}</p>}
                  {branchProductCost != null && <p>Company Branch gross margin before product-sale funding and operating expenses: PHP {(Number(form.registration_customer_price) - branchProductCost).toLocaleString()}</p>}
                  <p>Repeat orders use regular reseller prices. Branch registration uses the same customer total, regular reseller product value and HQ acquisition cost.</p>
                </div>}
              </fieldset>
              {/* Products in package */}
              <div>
                {editPkg && <RegistrationScents packageId={editPkg.id} />}
                <p className="mb-3 rounded-lg bg-blue-50 p-3 text-xs text-blue-900">Unused registration PINs can use updated contents only when total quantity, product value and outlet cost remain equal. Original payment snapshots and previously earned commissions stay unchanged; future registrations follow the retirement policy. Paid POS intakes and completed registrations keep their original contents.</p>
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
                <button onClick={() => setShowForm(false)}
                  className="flex-1 bg-[#F0F2F8] text-[#0D1B3E] text-sm rounded-lg py-2.5 hover:bg-[#e4e7f0] transition-colors">
                  Cancel
                </button>
                <button onClick={handleSubmit} disabled={formLoading}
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
