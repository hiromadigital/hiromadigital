'use client'

import { useState, useEffect, useCallback } from 'react'
import {proposedPrices} from '@/app/lib/v3Membership'
import {isV3Perfume,matchesPerfumePrices,launchPrices,pricingIssue} from '@/app/lib/catalogRules'
import PerfumePrices from './PerfumePrices'
import V3Pricing from './V3Pricing'
import Pagination, { PaginationMeta } from "@/app/components/ui/Pagination"

// ============================================================
// TYPES
// ============================================================

interface Product {
  starter_ids?: string[]
  id:               string
  barcode:          string | null
  name:             string
  description:      string | null
  type:             string
  price:            number  // SRP
  cost_price:       number
  regional_price:   number
  provincial_price: number
  city_price:       number
  branch_price:     number
  reseller_price:   number
  pu_value:         number
  binary_eligible:  boolean
  image_url:        string | null
  is_active:        boolean
  created_at:       string
}

// ============================================================
// PAGE
// ============================================================

export default function ProductsPage() {
  const [pricingProduct, setPricingProduct] = useState<Product | null>(null)
  const [products, setProducts] = useState<Product[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [typeFilter, setTypeFilter] = useState<'all' | 'physical' | 'digital'>('all')
  const [page, setPage] = useState(1)
  const [meta, setMeta] = useState<PaginationMeta>({ total: 0, page: 1, pageSize: 15, totalPages: 1 })
  const [stats, setStats] = useState({ total: 0, physical: 0, digital: 0, active: 0, inactive: 0 })
  const [showForm, setShowForm] = useState(false)
  const [editProduct, setEditProduct] = useState<Product | null>(null)
  const [form, setForm] = useState({
    name:             '',
    barcode:          '',
    description:      '',
    type:             'physical',
    srp:              '',
    cost_price:       '',
    regional_price:   '',
    provincial_price: '',
    city_price:       '',
    branch_price:     '',
    reseller_price:   '',
    pu_value:         '1',
    binary_eligible:  true,
    image_url:        '',
  })
  const [formLoading, setFormLoading] = useState(false)
  const [formError, setFormError] = useState('')
  const [formSuccess, setFormSuccess] = useState('')

  // Debounce search
  useEffect(() => {
    const t = setTimeout(() => setSearch(searchInput), 400)
    return () => clearTimeout(t)
  }, [searchInput])

  useEffect(() => { setPage(1) }, [typeFilter, search])

  const fetchProducts = useCallback(() => {
    setLoading(true)
    const params = new URLSearchParams({
      page: String(page), pageSize: '15',
      ...(typeFilter !== 'all' && { type: typeFilter }),
      ...(search && { search }),
    })
    fetch(`/api/admin/products?${params}`)
      .then((r) => r.json())
      .then((data) => {
        setProducts(data.products || [])
        if (data.meta)  setMeta(data.meta)
        if (data.stats) setStats(data.stats)
        setLoading(false)
      })
  }, [page, typeFilter, search])

  useEffect(() => { fetchProducts() }, [fetchProducts])

  const filtered = products

  const [securityPin,setSecurityPin]=useState('')
  const [confirmed,setConfirmed]=useState(false)
  const linked=editProduct?.starter_ids || []
  const prices={price:Number(form.srp),reseller_price:Number(form.reseller_price),city_price:Number(form.city_price),cost_price:Number(form.cost_price)}
  const changing=!!editProduct && (Object.entries(prices).some(([k,v])=>Number(editProduct[k as keyof Product])!==v) || Number(editProduct.branch_price)!==Number(form.branch_price))
  const perfume=!!editProduct && isV3Perfume(editProduct)
  const [usePreset,setUsePreset]=useState(false)
  const issue=linked.length ? pricingIssue(prices) : null
  const openCreate = () => {
    setSecurityPin(''); setConfirmed(false)
    setEditProduct(null)
    setUsePreset(false)
    setForm({ name: '', barcode: '', description: '', type: 'physical', srp: String(launchPrices.price), cost_price: String(launchPrices.cost_price), regional_price: '', provincial_price: '', city_price: String(launchPrices.city_price), branch_price: String(launchPrices.cost_price), reseller_price: String(launchPrices.reseller_price), image_url: '', pu_value: '1', binary_eligible: true })
    setFormError('')
    setFormSuccess('')
    setShowForm(true)
  }

  const v3Fields={srp:String(proposedPrices.retail),reseller_price:String(proposedPrices.reseller),
    city_price:String(proposedPrices.city),cost_price:String(proposedPrices.cost),branch_price:String(proposedPrices.cost)}
  const openEdit = (p: Product) => {
    setSecurityPin(''); setConfirmed(false)
    setEditProduct(p)
    setUsePreset(isV3Perfume(p))
    setForm({
      name:             p.name,
      barcode:          p.barcode || '',
      description:      p.description      || '',
      type:             p.type,
      srp:              String(p.price),
      cost_price:       String(p.cost_price),
      regional_price:   String(p.regional_price),
      provincial_price: String(p.provincial_price),
      city_price:       String(p.city_price),
      branch_price:     String(p.starter_ids?.length ? p.cost_price : p.branch_price),
      reseller_price:   String(p.reseller_price),
      pu_value:         String(p.pu_value || 0),
      binary_eligible:  p.binary_eligible ?? true,
      image_url:        p.image_url         || '',
      ...(isV3Perfume(p)?v3Fields:{}),
    })
    setFormError('')
    setFormSuccess('')
    setShowForm(true)
  }

  const handleSubmit = async () => {
    if(changing && (issue || !securityPin || (linked.length && !confirmed))){
      setFormError(issue || 'Confirm the updated prices and enter your Security PIN.')
      return
    }
    if (!form.name || !form.reseller_price) {
      setFormError('Name and reseller price are required.')
      return
    }
    setFormLoading(true)
    setFormError('')
    setFormSuccess('')

    const url    = '/api/admin/products'
    const method = editProduct ? 'PATCH' : 'POST'

    const changes=usePreset&&editProduct ? Object.fromEntries(Object.entries(form).filter(([key,value])=>{
      if(key==='srp'||key in v3Fields)return true
      const saved=editProduct[key as keyof Product]
      if(key==='regional_price'||key==='provincial_price')return false
      if(key==='pu_value')return Number(saved??0)!==Number(value)
      return (saved??'')!==value
    })) : {...form,pu_value:form.binary_eligible?'1':form.pu_value}
    if(usePreset&&editProduct&&form.binary_eligible&&!editProduct.binary_eligible)changes.pu_value='1'
    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...(editProduct && { id: editProduct.id, securityPin, starterIdsConfirmed:linked,
        expectedPrices:{price:editProduct.price,city_price:editProduct.city_price,cost_price:editProduct.cost_price,reseller_price:editProduct.reseller_price,branch_price:editProduct.branch_price} }), ...changes }),
    })
    setSecurityPin('')
    const data = await res.json()

    if (!res.ok) {
      setFormError(data.error || 'Failed to save product.')
    } else {
      setFormSuccess(editProduct ? 'Product updated!' : 'Product created!')
      fetchProducts()
      setTimeout(() => { setShowForm(false); setFormSuccess('') }, 1200)
    }
    setFormLoading(false)
  }

  const handleToggleActive = async (id: string, current: boolean) => {
    await fetch('/api/admin/products', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, is_active: !current }),
    })
    fetchProducts()
  }


  return (
    <div className="max-w-7xl mx-auto">

      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-xl font-semibold text-[#0D1B3E]">Products</h1>
          <p className="text-sm text-gray-400 mt-0.5">
            Manage your product catalog
          </p>
        </div>
        <button
          onClick={openCreate}
          className="bg-[#C9A84C] text-[#0D1B3E] text-xs font-semibold rounded-lg px-4 py-2 hover:bg-[#E8C96A] transition-colors"
        >
          + Add product
        </button>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-5">
        {[
          { label: 'Total Products', value: stats.total,    color: '#0D1B3E', icon: '📋', sub: 'All products' },
          { label: 'Physical',       value: stats.physical, color: '#0D1B3E', icon: '📦', sub: 'Physical goods' },
          { label: 'Digital',        value: stats.digital,  color: '#2563eb', icon: '💾', sub: 'Digital goods' },
          { label: 'Active',         value: stats.active,   color: '#1a7a4a', icon: '✅', sub: 'Available for sale' },
          { label: 'Inactive',       value: stats.inactive, color: '#e05252', icon: '❌', sub: 'Hidden from orders', badge: stats.inactive > 0 ? 'Hidden' : undefined },
        ].map((s) => (
          <div key={s.label} className="rounded-xl border p-4 transition-all hover:-translate-y-0.5 hover:shadow-lg"
            style={{ background: `linear-gradient(145deg, rgba(255,255,255,.15), rgba(0,0,0,.14)), ${s.color}`, borderColor: 'rgba(255,255,255,.3)', boxShadow: `0 8px 20px ${s.color}38` }}>
            <div className="flex items-start justify-between mb-3">
              <div className="w-9 h-9 rounded-xl flex items-center justify-center text-lg"
                style={{ backgroundColor: 'rgba(255,255,255,.2)' }}>{s.icon}</div>
              {s.badge && <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full"
                style={{ backgroundColor: 'rgba(255,255,255,.2)', color: '#fff' }}>{s.badge}</span>}
            </div>
            <p className="mb-1 text-xs font-bold uppercase tracking-wide text-white/80">{s.label}</p>
            <p className="text-2xl font-extrabold text-white">{s.value}</p>
            <p className="mt-1 text-[10px] font-medium text-white/70">{s.sub}</p>
          </div>
        ))}
      </div>

      <PerfumePrices reload={fetchProducts}/>
      <div className="bg-white rounded-2xl border border-[#0D1B3E]/8 overflow-hidden">

        {/* Search & Filter */}
        <div className="flex items-center gap-3 px-4 py-3 border-b border-[#0D1B3E]/8">
          <div className="flex items-center gap-2 flex-1 bg-[#f8f9fc] border border-[#0D1B3E]/10 rounded-xl px-3 py-2 focus-within:border-[#C9A84C] transition-colors">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" className="text-gray-300 flex-shrink-0">
              <circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/>
            </svg>
            <input value={searchInput} onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search products..."
              className="flex-1 bg-transparent text-sm text-[#0D1B3E] outline-none placeholder:text-gray-300" />
          </div>
          <div className="flex gap-1">
            {(['all', 'physical', 'digital'] as const).map((f) => (
              <button
                key={f}
                onClick={() => setTypeFilter(f)}
                className={`text-xs px-3 py-1.5 rounded-lg capitalize transition-colors ${
                  typeFilter === f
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
        <div className="grid grid-cols-7 px-4 py-2.5 bg-[#f8f9fc] border-b border-[#0D1B3E]/8">
          {['Product', 'Type', 'Price', 'PU / Binary', 'Status', 'Added', 'Actions'].map((h) => (
            <p key={h} className="text-xs text-gray-400 uppercase tracking-wide font-medium">{h}</p>
          ))}
        </div>

        {/* Rows */}
        {loading ? (
          <div className="px-4 py-12 text-center">
            <div className="w-6 h-6 border-2 border-[#C9A84C] border-t-transparent rounded-full animate-spin mx-auto mb-2" />
            <p className="text-gray-400 text-sm">Loading...</p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-4 py-12 text-center">
            <p className="text-gray-400 text-sm mb-2">No products yet</p>
            <button
              onClick={openCreate}
              className="text-xs text-[#C9A84C] hover:underline"
            >
              Add your first product →
            </button>
          </div>
        ) : (
          filtered.map((p) => (
            <div key={p.id}
              className="grid grid-cols-7 px-4 py-3.5 border-b border-[#0D1B3E]/5 hover:bg-[#f8f9fc] transition-colors items-center"
            >
              {/* Product name */}
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl flex items-center justify-center text-lg flex-shrink-0"
                  style={{ background: p.type === 'physical' ? '#eef0f8' : '#fef6e4' }}>
                  {p.type === 'physical' ? '📦' : '💾'}
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#0D1B3E] truncate">{p.name}</p>
                  {p.description && <p className="text-[10px] text-gray-400 truncate">{p.description}</p>}
                </div>
              </div>
              {/* Type */}
              <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium w-fit ${
                p.type === 'physical' ? 'bg-[#eef0f8] text-[#0D1B3E]' : 'bg-[#fef6e4] text-[#9a6f1e]'
              }`}>
                {p.type === 'physical' ? 'Physical' : 'Digital'}
              </span>
              {/* Pricing */}
              <div className="space-y-0.5">
                <p className="text-xs font-bold text-[#C9A84C]">₱{Number(p.price).toLocaleString()} <span className="text-[10px] font-normal text-gray-400">SRP</span></p>
                <p className="text-[10px] text-gray-400">Cost: ₱{Number(p.cost_price).toLocaleString()}</p>
                <p className="text-[10px] text-gray-400">Reseller: ₱{Number(p.reseller_price).toLocaleString()}</p>
                {p.type === 'physical' && <button type="button" onClick={e=>{
                  e.stopPropagation()
                  if(isV3Perfume(p))openEdit(p)
                  else setPricingProduct(p)
                }} className="text-xs font-semibold text-blue-700 underline">{isV3Perfume(p)&&matchesPerfumePrices(p)?'V3 prices applied':'V3 pricing'}</button>}
              </div>
              {/* PU & Binary */}
              <div className="space-y-1">
                <span className="inline-flex items-center gap-1 text-[10px] bg-[#fef6e4] text-[#9a6f1e] px-2 py-0.5 rounded-full font-semibold">
                  ⭐ {p.pu_value || 0} PU
                </span>
                <br />
                <span className={`inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full font-semibold ${p.binary_eligible ? 'bg-[#e8f7ef] text-[#1a7a4a]' : 'bg-[#fdecea] text-[#e05252]'}`}>
                  {p.binary_eligible ? '✓ Binary' : '✕ No binary'}
                </span>
              </div>
              {/* Status */}
              <span className={`inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full font-semibold w-fit ${
                p.is_active ? 'bg-[#e8f7ef] text-[#1a7a4a]' : 'bg-[#fdecea] text-[#a03030]'
              }`}>
                <span className={`w-1.5 h-1.5 rounded-full ${p.is_active ? 'bg-[#1a7a4a]' : 'bg-[#a03030]'}`} />
                {p.is_active ? 'Active' : 'Inactive'}
              </span>
              {/* Date */}
              <p className="text-[10px] text-gray-400">
                {new Date(p.created_at).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' })}
              </p>
              {/* Actions */}
              <div className="flex items-center gap-1.5">
                {/* Edit */}
                <button onClick={() => openEdit(p)} title="Edit product"
                  className="w-8 h-8 rounded-lg bg-[#f8f9fc] border border-[#0D1B3E]/8 hover:bg-[#C9A84C] hover:border-[#C9A84C] hover:text-white text-[#0D1B3E] transition-all flex items-center justify-center">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>
                    <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
                  </svg>
                </button>
                {/* Activate / Deactivate */}
                <button onClick={() => handleToggleActive(p.id, p.is_active)}
                  title={p.is_active ? 'Deactivate product' : 'Activate product'}
                  className={`w-8 h-8 rounded-lg border transition-all flex items-center justify-center ${
                    p.is_active
                      ? 'bg-[#fdecea] border-[#fdecea] text-[#e05252] hover:bg-[#e05252] hover:text-white'
                      : 'bg-[#e8f7ef] border-[#e8f7ef] text-[#1a7a4a] hover:bg-[#1a7a4a] hover:text-white'
                  }`}>
                  {p.is_active ? (
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="12" cy="12" r="10"/><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/>
                    </svg>
                  ) : (
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="20 6 9 17 4 12"/>
                    </svg>
                  )}
                </button>
              </div>
            </div>
          ))
        )}
        <Pagination meta={meta} onPageChange={setPage} />
      </div>

      {/* Form Modal */}
      {pricingProduct && <V3Pricing id={pricingProduct.id} name={pricingProduct.name}
        close={()=>setPricingProduct(null)}/>}
      {showForm && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center px-4 py-6">
          <div className="bg-white rounded-2xl w-full max-w-md shadow-2xl overflow-hidden flex flex-col max-h-full">
            <div className="bg-[#010521] px-6 py-4 flex items-center justify-between">
              <h2 className="text-white font-semibold text-sm">
                {editProduct ? 'Edit product' : 'Add new product'}
              </h2>
              <button onClick={() => setShowForm(false)} className="text-white/50 hover:text-white text-lg cursor-pointer">✕</button>
            </div>
            <div className="p-6 flex flex-col gap-4 overflow-y-auto">

              <div>
                <label className="block text-xs text-gray-400 mb-1">Product name <span className="text-[#C9A84C]">*</span></label>
                <input
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="e.g. Hiroma Oud 50ml"
                  className="w-full bg-[#F0F2F8] border border-[#0D1B3E]/15 rounded-lg px-3 py-2 text-sm outline-none focus:border-[#C9A84C]"
                />
              </div>

              <div>
                <label className="block text-xs text-gray-400 mb-1">Official barcode <span className="font-normal">(optional)</span></label>
                <input
                  value={form.barcode}
                  onChange={(e) => setForm({ ...form, barcode: e.target.value.toUpperCase().replace(/[^A-Z0-9._-]/g, '') })}
                  placeholder="Scan or enter the product barcode"
                  maxLength={64}
                  className="w-full bg-[#F0F2F8] border border-[#0D1B3E]/15 rounded-lg px-3 py-2 font-mono text-sm uppercase outline-none focus:border-[#C9A84C]"
                />
                <p className="mt-1 text-[10px] text-gray-400">Must be unique. POS scanners use this value; pricing remains controlled by Admin.</p>
              </div>

              <div>
                <label className="block text-xs text-gray-400 mb-1">Description</label>
                <textarea
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="Product description..."
                  rows={2}
                  className="w-full bg-[#F0F2F8] border border-[#0D1B3E]/15 rounded-lg px-3 py-2 text-sm outline-none focus:border-[#C9A84C] resize-none"
                />
              </div>

              <div>
                <label className="block text-xs text-gray-400 mb-1">Type <span className="text-[#C9A84C]">*</span></label>
                <select
                  value={form.type}
                  onChange={(e) => setForm({ ...form, type: e.target.value })}
                  className="w-full bg-[#F0F2F8] border border-[#0D1B3E]/15 rounded-lg px-3 py-2 text-sm outline-none focus:border-[#C9A84C]"
                >
                  <option value="physical">Physical</option>
                  <option value="digital">Digital</option>
                </select>
              </div>

              <div className="bg-[#F0F2F8] rounded-xl p-3 space-y-3">
                {perfume&&editProduct&&<div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-bold text-[#0d2046]">V3 membership pricing</h3>
                    <button type="button" className="text-xs font-semibold underline" onClick={()=>{
                      setSecurityPin('');setConfirmed(false)
                      setForm({...form,...(usePreset?{srp:String(editProduct.price),reseller_price:String(editProduct.reseller_price),
                        cost_price:String(editProduct.cost_price),branch_price:String(editProduct.branch_price),city_price:String(editProduct.city_price)}:v3Fields)})
                      setUsePreset(!usePreset)
                    }}>{usePreset?'Keep saved prices':'Use V3 prices'}</button>
                  </div>
                  {usePreset&&<>
                    <p className="rounded-lg bg-[#0d2046] p-3 text-xs text-white">{changing?'V3 prices are ready to apply. Enter your Admin Security PIN and update this product to save.':'The catalog matches V3 pricing.'}</p>
                    <div className="grid grid-cols-2 gap-3">
                      {([
                        ['Walk-in & registered',proposedPrices.retail,editProduct.price],
                        ['Loyalty member',proposedPrices.loyalty,null],
                        ['Business reseller',proposedPrices.reseller,editProduct.reseller_price],
                        ['Authorized dealer',proposedPrices.dealer,null],
                        ['City distributor',proposedPrices.city,editProduct.city_price],
                        ['HQ & branch cost',proposedPrices.cost,editProduct.cost_price],
                      ] as const).map(([label,value,current])=><div key={label} className="rounded-lg bg-white p-3">
                        <p className="text-xs font-medium text-slate-700">{label}</p>
                        <strong className="text-lg text-[#0d2046]">₱{value}</strong>
                        <p className="text-xs text-slate-600">{current===null?'V3 checkout rule':Number(current)===value?'Saved':'Saved ₱'+Number(current)}</p>
                      </div>)}
                    </div>
                    {Number(editProduct.branch_price)!==Number(editProduct.cost_price)&&<p className="text-xs">Saved Branch price ₱{Number(editProduct.branch_price)} → ₱{proposedPrices.cost}</p>}
                    <p className="text-xs leading-5">Loyalty starts at bottle six. Dealer pricing requires approval. These two rates require V3 checkout. Regional and provincial prices stay unchanged.</p>
                  </>}
                </div>}
                {!usePreset&&<>
                <div className="flex items-center justify-between">
                  <p className="text-xs font-medium text-[#0D1B3E]">Price Points</p>
                  {form.type==='physical' && <button type="button" className="text-xs font-semibold underline" onClick={()=>{
                    setConfirmed(false)
                    setForm({...form,srp:String(launchPrices.price),reseller_price:String(launchPrices.reseller_price),
                      city_price:String(launchPrices.city_price),cost_price:String(launchPrices.cost_price),branch_price:String(launchPrices.cost_price)})
                  }}>Use launch prices</button>}
                </div>
                <div className="grid grid-cols-2 gap-3">
                  {[
                    { label: 'SRP',              key: 'srp',              hint: 'Suggested Retail Price shown to customers *',   required: true  },
                    { label: 'Reseller Price',   key: 'reseller_price',   hint: 'Price reseller pays to city dist *',             required: true  },
                    { label: 'Cost Price',       key: 'cost_price',       hint: 'Production / source cost',                      required: false },
                    { label: 'City Price',       key: 'city_price',       hint: 'Price city distributor pays',                   required: false },
                    { label: 'Branch Price',     key: 'branch_price',     hint: 'Internal transfer price for Hiroma branches',    required: false },
                    { label: 'Provincial Price', key: 'provincial_price', hint: 'Price provincial distributor pays',             required: false },
                    { label: 'Regional Price',   key: 'regional_price',   hint: 'Price regional distributor pays',               required: false },
                  ].map((f) => (
                    <div key={f.key} className="">
                      <label className="block text-xs text-gray-400 mb-1">
                        {f.label} {f.required && <span className="text-[#C9A84C]">*</span>}
                      </label>
                      <div className="relative">
                        <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400 text-xs">₱</span>
                        <input
                          type="number" min={0}
                          value={form[f.key as keyof typeof form] as string}
                          readOnly={!!linked.length && f.key==='branch_price'}
                          onChange={(e) => {
                            setConfirmed(false)
                            setForm({ ...form, [f.key]: e.target.value, ...(linked.length && f.key==='cost_price'?{branch_price:e.target.value}:{}) })
                          }}
                          placeholder="0.00"
                          className="w-full bg-white border border-[#0D1B3E]/15 rounded-lg pl-6 pr-3 py-2 text-sm outline-none focus:border-[#C9A84C]"
                        />
                      </div>
                      <p className="text-[10px] text-gray-400 mt-0.5">{f.hint}</p>
                    </div>
                  ))}
                </div>
                </>}
                {!!linked.length && <div className="mt-3 space-y-1 rounded-xl bg-slate-100 p-3 text-sm">
                  <strong>Starter · {linked.length} linked scents</strong>
                  {issue ? <p role="alert">{issue}</p> : <>
                    <p>City PIN and activation load per bottle · ₱{prices.price-prices.reseller_price}</p>
                    <p>City gross margin · ₱{prices.reseller_price-prices.city_price} · HQ wholesale margin · ₱{prices.city_price-prices.cost_price}</p>
                    <p>Branch uses company cost. Internal transfer payment ₱0.</p>
                    {changing && <label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> Apply these prices to all {linked.length} Starter scents</label>}
                  </>}
                </div>}
                {changing && <label className="mt-3 block text-sm">Admin Security PIN
                  <input type="password" autoComplete="off" inputMode="numeric" value={securityPin} onChange={e=>setSecurityPin(e.target.value)} className="ml-2 rounded-lg border p-2"/>
                </label>}
              </div>

              <div>
                <label className="block text-xs text-gray-400 mb-1">Image URL</label>
                <input
                  value={form.image_url}
                  onChange={(e) => setForm({ ...form, image_url: e.target.value })}
                  placeholder="https://..."
                  className="w-full bg-[#F0F2F8] border border-[#0D1B3E]/15 rounded-lg px-3 py-2 text-sm outline-none focus:border-[#C9A84C]"
                />
              </div>

              {/* PU & Binary Settings */}
              <div className="border-t border-[#0D1B3E]/8 pt-4">
                <p className="text-xs font-semibold text-[#0D1B3E] mb-3">MLM / Binary Settings</p>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-gray-400 mb-1">
                      PU Value
                      <span className="ml-1 text-[#C9A84C]">(Product Units)</span>
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={form.binary_eligible ? '1' : form.pu_value}
                      readOnly={form.binary_eligible}
                      onChange={(e) => setForm({ ...form, pu_value: e.target.value })}
                      placeholder="0"
                      className="w-full bg-[#F0F2F8] border border-[#0D1B3E]/15 rounded-lg px-3 py-2 text-sm outline-none focus:border-[#C9A84C]"
                    />
                    <p className="text-[10px] text-gray-400 mt-1">Each qualifying bottle carries 1 PU. One PU left plus one PU right forms one Product Matching Rewards pair.</p>
                  </div>
                  <div>
                    <label className="block text-xs text-gray-400 mb-1">Binary Eligible</label>
                    <div className="flex gap-2 mt-1">
                      <button
                        type="button"
                        onClick={() => setForm({ ...form, binary_eligible: true })}
                        className={`flex-1 py-2 rounded-lg text-xs font-medium border transition-all ${form.binary_eligible ? 'bg-[#1a7a4a] text-white border-[#1a7a4a]' : 'bg-[#F0F2F8] text-gray-400 border-transparent'}`}>
                        ✅ Yes
                      </button>
                      <button
                        type="button"
                        onClick={() => setForm({ ...form, binary_eligible: false })}
                        className={`flex-1 py-2 rounded-lg text-xs font-medium border transition-all ${!form.binary_eligible ? 'bg-[#e05252] text-white border-[#e05252]' : 'bg-[#F0F2F8] text-gray-400 border-transparent'}`}>
                        ❌ No
                      </button>
                    </div>
                    <p className="text-[10px] text-gray-400 mt-1">Count in binary pairing system</p>
                  </div>
                </div>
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
                <button
                  onClick={() => setShowForm(false)}
                  className="flex-1 bg-[#F0F2F8] text-[#0D1B3E] text-sm rounded-lg py-2.5 hover:bg-[#e4e7f0] transition-colors"
                >
                  Cancel
                </button>
                <button
                  onClick={handleSubmit}
                  disabled={formLoading}
                  className="flex-1 bg-[#C9A84C] text-[#0D1B3E] font-semibold text-sm rounded-lg py-2.5 hover:bg-[#E8C96A] transition-colors disabled:opacity-60"
                >
                  {formLoading ? 'Saving...' : editProduct ? (usePreset&&changing?'Apply V3 prices & update':'Update product') : 'Add product'}
                </button>
              </div>

            </div>
          </div>
        </div>
      )}

    </div>
  )
}
