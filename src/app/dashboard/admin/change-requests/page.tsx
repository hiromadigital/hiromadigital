'use client'

import { useEffect, useState, type FormEvent } from 'react'
import { APPROVAL_ACTIONS, PRODUCT_FIELDS, SETTING_KEYS, sameApprovalValues, type ChangeValues } from '@/app/lib/adminApprovalPolicy'

type Row = { id:string; maker_id:string; maker_name:string; action:string; target_id:string|null; reason:string; status:string; before_values:ChangeValues; proposed_values:ChangeValues; reviewer_name:string|null; decision_reason:string|null; created_at:string; decided_at:string|null }
type Product = Record<string,string|number|boolean|null> & {id:string;name:string}
const labels: Record<string,string> = {product_create:'Create product',product_update:'Update product',product_archive:'Archive product',settings_update:'Update system settings',price:'SRP',pu_value:'PU value',payout_cutoff_days:'Cutoff days',payout_date_map:'Payout day map',minimum_payout_amount:'Minimum payout',pu_reset_month:'PU reset month',pu_reset_day:'PU reset day'}
const label = (key:string) => labels[key] || key.replaceAll('_',' ').replace(/^./,c=>c.toUpperCase())
const date = (value:string) => new Date(value).toLocaleString('en-PH',{timeZone:'Asia/Manila'})
const emptyProduct = () => ({name:'',barcode:'',description:'',type:'physical',price:'',cost_price:'0',regional_price:'0',provincial_price:'0',city_price:'0',branch_price:'0',reseller_price:'',image_url:'',is_active:true,pu_value:0,binary_eligible:true}) as ChangeValues
const fieldClass = 'w-full rounded-xl border border-gray-300 bg-white px-3 py-2.5 text-sm text-[#0D1B3E] focus:border-[#A18232] focus:outline-none focus:ring-2 focus:ring-[#C9A84C]/20'
const buttonClass = 'rounded-xl bg-[#0D1B3E] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50'

async function api(url:string,init?:RequestInit) {
  const response = await fetch(url,{cache:'no-store',...init})
  const data = await response.json()
  if (!response.ok) throw new Error(data.error || 'Request failed.')
  return data
}
export default function ChangeApprovals() {
  const [rows,setRows] = useState<Row[]>([])
  const [role,setRole] = useState('')
  const [actor,setActor] = useState('')
  const [page,setPage] = useState(1)
  const [status,setStatus] = useState('pending')
  const [hasMore,setHasMore] = useState(false)
  const [loading,setLoading] = useState(true)
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const [message,setMessage] = useState('')
  const [action,setAction] = useState('product_update')
  const [products,setProducts] = useState<Product[]>([])
  const [search,setSearch] = useState('')
  const [target,setTarget] = useState('')
  const [values,setValues] = useState<ChangeValues>(emptyProduct)
  const [settings,setSettings] = useState<ChangeValues>({})
  const [reason,setReason] = useState('')
  const [submissionId,setSubmissionId] = useState('')
  const [selected,setSelected] = useState<Row|null>(null)
  const [decisionReason,setDecisionReason] = useState('')
  const [decision,setDecision] = useState<'approve'|'reject'|'cancel'|null>(null)
  const [resourcesReady,setResourcesReady] = useState(false)
  const canMake = role==='maker'||role==='owner'
  const canReview = role==='approver'||role==='owner'

  async function loadRequests() {
    setLoading(true)
    try {
      const data = await api(`/api/admin/change-requests?page=${page}&status=${status}`)
      setRows(data.requests);setRole(data.role);setActor(data.actor_id);setHasMore(data.hasMore)
    } catch(e) {setError(e instanceof Error?e.message:'Could not load requests.')}
    finally {setLoading(false)}
  }
  useEffect(()=>{void loadRequests()},[page,status]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(()=>{
    if (!canMake) return
    let active=true
    setResourcesReady(false)
    void Promise.all([api('/api/admin/products?pageSize=100'),api('/api/admin/change-requests?resource=settings')]).then(([p,s])=>{
      if (!active) return
      setProducts(p.products);setSettings(Object.fromEntries(Object.entries(s.settings as ChangeValues).map(([k,v])=>[k,v??({payout_cutoff_days:'15,31',payout_date_map:'{"15":"18","31":"3"}',minimum_payout_amount:'500.00',pu_reset_month:'3',pu_reset_day:'1'} as ChangeValues)[k]])));setResourcesReady(true)
    }).catch(e=>{if(active)setError(e.message)})
    return ()=>{active=false}
  },[canMake])
  useEffect(()=>{setSubmissionId(crypto.randomUUID())},[action,target,values,settings,reason])
  function chooseAction(next:string) {setAction(next);setTarget('');setValues(emptyProduct())}
  function chooseProduct(id:string) {
    setTarget(id)
    const product=products.find(p=>p.id===id)
    if(product) setValues(Object.fromEntries(PRODUCT_FIELDS.map(key=>[key,product[key]??''])))
  }
  async function searchProducts() {
    setError('')
    try {const data=await api(`/api/admin/products?pageSize=100&search=${encodeURIComponent(search)}`);setProducts(data.products);setTarget('')}
    catch(e){setError(e instanceof Error?e.message:'Could not search products.')}
  }
  async function submit(event:FormEvent) {
    event.preventDefault();setBusy(true);setError('');setMessage('')
    try {
      await api('/api/admin/change-requests',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,target_id:target||null,values:action==='settings_update'?settings:values,reason,client_request_id:submissionId})})
      setMessage('Submitted for independent approval. Live data has not changed.');setReason('');setSubmissionId(crypto.randomUUID());await loadRequests()
    }catch(e){setError(e instanceof Error?e.message:'Could not submit change.')}
    finally{setBusy(false)}
  }
  async function decide() {
    if(!selected||!decision)return
    setBusy(true);setError('');setMessage('')
    try {
      const data=await api('/api/admin/change-requests',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:selected.id,decision,reason:decisionReason})})
      setMessage(data.request.status==='stale'?'Original data changed. Nothing was applied; the Maker must submit a new request.':data.request.status==='approved'?'Approved and applied successfully.':`Request ${data.request.status}.`)
      setSelected(data.request);setDecision(null);await loadRequests()
    }catch(e){setError(e instanceof Error?e.message:'Could not process decision.');await loadRequests()}
    finally{setBusy(false)}
  }
  return <section className="mx-auto max-w-7xl space-y-5">
    <div><h1 className="text-2xl font-bold text-[#0D1B3E]">Change Approvals</h1><p className="mt-1 text-sm leading-6 text-gray-500">Product and System Settings changes need an independent review before they take effect.</p></div>
    <div className="rounded-2xl border border-[#C9A84C]/30 bg-[#C9A84C]/10 p-4 text-sm leading-6 text-[#0D1B3E]">Maker submits · Approver reviews · System applies and records the decision. You cannot approve your own request. Owners can submit and independently review; existing Owner direct access remains available. Employee Staff Access is separate.</div>
    {error&&<p role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-700">{error}</p>}
    {message&&<p role="status" className="rounded-xl bg-green-50 p-4 text-sm text-green-800">{message}</p>}
    <div className={`grid items-start gap-6 ${canMake?'xl:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]':''}`}>
      {canMake&&<form onSubmit={submit} className="min-w-0 space-y-4 rounded-2xl bg-white p-5 shadow-sm sm:p-6">
        <h2 className="font-semibold text-[#0D1B3E]">Propose a change</h2>
        <label className="block space-y-1.5 text-sm font-medium">Change type<select disabled={busy} value={action} onChange={e=>chooseAction(e.target.value)} className={fieldClass}>{APPROVAL_ACTIONS.map(key=><option key={key} value={key}>{label(key)}</option>)}</select></label>
        {(action==='product_update'||action==='product_archive')&&<div className="space-y-3">
          <div className="flex gap-2"><input aria-label="Search products" placeholder="Search products by name" value={search} onChange={e=>setSearch(e.target.value)} className={fieldClass}/><button type="button" disabled={busy} onClick={()=>void searchProducts()} className={buttonClass}>Search</button></div>
          <label className="block space-y-1.5 text-sm font-medium">Product<select required value={target} disabled={busy} onChange={e=>chooseProduct(e.target.value)} className={fieldClass}><option value="">Select a product</option>{products.map(p=><option value={p.id} key={p.id}>{p.name}{p.is_active?'':' (inactive)'}</option>)}</select></label>
        </div>}
        {action==='product_archive'&&<p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">Approval makes the product inactive. Its history and existing records are retained.</p>}
        {action==='settings_update'?<div className="space-y-4">{SETTING_KEYS.map(key=><label key={key} className="block space-y-1.5 text-sm font-medium">{label(key)}<input required value={String(settings[key]??'')} onChange={e=>setSettings({...settings,[key]:e.target.value})} className={fieldClass}/></label>)}<p className="text-xs leading-5 text-gray-500">Cutoff example: 15,31. Payout map example: {`{"15":"18","31":"3"}`}. Dates use Asia/Manila.</p></div>:action!=='product_archive'&&<fieldset disabled={busy||(action==='product_update'&&!target)} className="grid gap-4 sm:grid-cols-2">
          {PRODUCT_FIELDS.map(key=><label key={key} className={`block space-y-1.5 text-sm font-medium ${['name','description','image_url'].includes(key)?'sm:col-span-2':''}`}>{label(key)}{['is_active','binary_eligible'].includes(key)?<select value={String(values[key])} onChange={e=>setValues({...values,[key]:e.target.value==='true'})} className={fieldClass}><option value="true">Yes</option><option value="false">No</option></select>:key==='type'?<select value={String(values[key])} onChange={e=>setValues({...values,[key]:e.target.value})} className={fieldClass}><option value="physical">Physical</option><option value="digital">Digital</option></select>:<input required={['name','price','reseller_price'].includes(key)} value={String(values[key]??'')} onChange={e=>setValues({...values,[key]:e.target.value})} className={fieldClass}/>}</label>)}
        </fieldset>}
        <label className="block space-y-1.5 text-sm font-medium">Reason for change<textarea required minLength={10} maxLength={2000} rows={3} value={reason} onChange={e=>setReason(e.target.value)} placeholder="Explain why this change is needed." className={fieldClass}/></label>
        <button disabled={busy||!resourcesReady||!submissionId||(['product_update','product_archive'].includes(action)&&!target)} className="w-full rounded-xl bg-[#C9A84C] px-4 py-3 text-sm font-semibold text-[#0D1B3E] disabled:opacity-50">{busy?'Saving…':'Submit for approval'}</button>
      </form>}
      <div className="min-w-0 space-y-5">
        <section className="overflow-hidden rounded-2xl bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b p-5"><h2 className="font-semibold text-[#0D1B3E]">Requests and history</h2><select aria-label="Filter request status" value={status} onChange={e=>{setStatus(e.target.value);setPage(1)}} className="rounded-xl border px-3 py-2 text-sm">{['pending','all','approved','rejected','cancelled','stale'].map(s=><option key={s} value={s}>{label(s)}</option>)}</select></div>
          {loading?<p className="p-5 text-sm text-gray-500">Loading requests…</p>:!rows.length?<p className="p-5 text-sm text-gray-500">No requests match this filter.</p>:rows.map(row=><button key={row.id} onClick={()=>{setSelected(row);setDecision(null);setDecisionReason('')}} className={`block w-full border-b p-5 text-left transition hover:bg-gray-50 ${selected?.id===row.id?'bg-amber-50/50':''}`}><div className="flex flex-wrap justify-between gap-2"><b className="text-sm text-[#0D1B3E]">{label(row.action)}</b><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${row.status==='approved'?'bg-green-50 text-green-800':row.status==='pending'?'bg-amber-50 text-amber-800':'bg-gray-100 text-gray-600'}`}>{label(row.status)}</span></div><p className="mt-2 line-clamp-2 text-sm text-gray-600">{row.reason}</p><p className="mt-2 text-xs text-gray-500">{row.maker_name} · {date(row.created_at)}</p></button>)}
          <div className="flex items-center justify-between p-4"><button disabled={page===1||loading} onClick={()=>setPage(page-1)} className="text-sm disabled:opacity-30">Previous</button><span className="text-xs text-gray-500">Page {page}</span><button disabled={!hasMore||loading} onClick={()=>setPage(page+1)} className="text-sm disabled:opacity-30">Next</button></div>
        </section>
        {selected&&<section className="space-y-4 rounded-2xl bg-white p-5 shadow-sm sm:p-6">
          <h2 className="font-semibold text-[#0D1B3E]">Review {label(selected.action).toLowerCase()}</h2>
          <dl className="space-y-2 text-sm leading-6"><div><dt className="font-medium">Submitted by</dt><dd>{selected.maker_name} · {date(selected.created_at)}</dd></div><div><dt className="font-medium">Reason</dt><dd className="break-words">{selected.reason}</dd></div></dl>
          <div className="overflow-x-auto rounded-xl border"><table className="w-full text-left text-sm"><thead className="bg-gray-50 text-xs text-gray-600"><tr><th className="p-3">Field</th><th className="p-3">Current at submission</th><th className="p-3">Proposed</th></tr></thead><tbody>{Object.entries(selected.proposed_values).filter(([key,value])=>!sameApprovalValues(value,selected.before_values[key])).map(([key,value])=><tr key={key} className="border-t align-top"><th className="p-3 font-medium">{label(key)}</th><td className="max-w-48 break-words p-3 text-gray-500">{String(selected.before_values[key]??'—')}</td><td className="max-w-48 break-words p-3 font-medium text-[#0D1B3E]">{String(value??'—')}</td></tr>)}</tbody></table></div>
          {selected.reviewer_name&&<p className="text-sm text-gray-600">Reviewed by {selected.reviewer_name}{selected.decided_at?` · ${date(selected.decided_at)}`:''}</p>}
          {selected.decision_reason&&<p className="break-words rounded-xl bg-gray-50 p-3 text-sm text-gray-600">{selected.decision_reason}</p>}
          {selected.status==='pending'&&<div className="space-y-3">
            {canReview&&actor!==selected.maker_id&&<div className="flex flex-wrap gap-3"><button disabled={busy} onClick={()=>{setDecision('approve');setDecisionReason('Reviewed and approved.')}} className={buttonClass}>Approve change</button><button disabled={busy} onClick={()=>{setDecision('reject');setDecisionReason('')}} className="rounded-xl border border-red-200 px-4 py-2.5 text-sm font-semibold text-red-700">Reject</button></div>}
            {canMake&&actor===selected.maker_id&&<><p className="text-sm text-gray-500">An independent Approver must decide your request.</p><button disabled={busy} onClick={()=>{setDecision('cancel');setDecisionReason('Cancelled by the Maker.')}} className="text-sm font-medium text-red-700">Cancel my request</button></>}
            {decision&&<div className="space-y-3 rounded-xl border border-[#C9A84C]/40 bg-amber-50/50 p-4"><p className="text-sm font-semibold">Confirm {decision}{decision==='approve'?' and apply these values to the system':''}?</p><label className="block text-sm">Decision note<textarea value={decisionReason} minLength={decision==='reject'?10:1} maxLength={2000} onChange={e=>setDecisionReason(e.target.value)} className={`${fieldClass} mt-2`}/></label><div className="flex gap-3"><button disabled={busy||decisionReason.trim().length<(decision==='reject'?10:1)} onClick={()=>void decide()} className={buttonClass}>{busy?'Processing…':`Confirm ${decision}`}</button><button disabled={busy} onClick={()=>setDecision(null)} className="text-sm">Keep reviewing</button></div></div>}
          </div>}
        </section>}
      </div>
    </div>
  </section>
}
