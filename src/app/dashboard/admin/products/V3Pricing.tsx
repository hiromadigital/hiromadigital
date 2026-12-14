'use client'

import {useEffect, useRef, useState} from 'react'
import {keys, labels, proposedPrices, validPrices, type Prices} from '@/app/lib/v3Membership'

const url = '/api/admin/products/v3-pricing'
export default function V3Pricing({id,name,close}:{id:string;name:string;close:()=>void}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [prices,setPrices] = useState<Prices>(proposedPrices)
  const [revision,setRevision] = useState(0)
  const [mode,setMode] = useState<'loading'|'preview'|'draft'|'failed'>('loading')
  const [pin,setPin] = useState('')
  const [saving,setSaving] = useState(false)
  const [message,setMessage] = useState('')
  useEffect(()=>{
    const el = dialog.current!
    el.showModal()
    const controller = new AbortController()
    fetch(url+'?id='+encodeURIComponent(id),{signal:controller.signal,cache:'no-store'})
      .then(async r=>{
        const data = await r.json()
        if (!r.ok) throw Error(data.error)
        if (data.draft) {
          const {revision,...values} = data.draft
          setPrices(values)
          setRevision(revision)
        }
        setMode(data.enabled?'draft':'preview')
      }).catch(e=>{
        if (!controller.signal.aborted) {
          setMode('failed')
          setMessage(e.message || 'Unable to load pricing.')
        }
      })
    return ()=>{controller.abort();el.close()}
  },[id])
  async function save() {
    setSaving(true)
    setMessage('')
    try {
      const res = await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({id,revision,prices,securityPin:pin})})
      const data = await res.json()
      if (!res.ok) return setMessage(data.error)
      setRevision(data.revision)
      setMessage('Draft saved. Current selling prices are unchanged.')
    } catch {setMessage('Could not confirm save. Reopen this product to check.')}
    finally {setSaving(false);setPin('')}
  }
  return <dialog ref={dialog} onCancel={close} aria-labelledby="v3-prices"
    className="m-auto w-[94vw] max-w-xl overflow-y-auto rounded-2xl text-[#0d1b3e] shadow-xl backdrop:bg-slate-950/60">
    <header className="flex items-center justify-between bg-[#080f31] px-6 py-5 text-white">
      <div><p className="text-xs text-amber-200">V3 MEMBERSHIP PRICING</p>
        <h2 id="v3-prices" className="text-lg font-bold">{name}</h2></div>
      <button aria-label="Close pricing" className="text-2xl" onClick={close}>×</button>
    </header>
    <section className="space-y-4 p-6 text-sm">
      {mode==='loading' && <p>Loading prices…</p>}
      {(mode==='draft'||mode==='preview') && <>
        <p className="rounded-xl bg-slate-100 p-3">{mode==='preview'
          ? 'Preview only. Changes here are temporary until the V3 staging database is ready.'
          : (revision ? 'Draft '+revision : 'Proposed defaults')+' · Saving does not change checkout prices.'}</p>
        <div className="grid gap-3 sm:grid-cols-2">{keys.map(k=>
          <label key={k} className="text-xs font-medium">{labels[k]} (₱)
            <input type="number" min="1" max="1000000" step="1" disabled={saving} value={prices[k]||''}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-base"
              onChange={e=>{setPrices({...prices,[k]:Number(e.target.value)});setMessage('')}}/>
          </label>)}</div>
        {validPrices(prices) ? <div className="space-y-1 border-t border-slate-200 pt-3 text-xs">
          <p>After 5 verified bottles, members save ₱{prices.retail-prices.loyalty} per bottle from bottle 6.</p>
          <p>Reseller and dealer prices require approval. Branch transfers record ₱0 in sales.</p>
        </div> : <p role="alert">Enter descending whole-peso prices from ₱1 to ₱1,000,000.</p>}
        {mode==='draft' && <label className="block">Security PIN
          <input type="password" inputMode="numeric" autoComplete="off" value={pin} disabled={saving}
            className="ml-2 w-32 rounded-lg border p-2" onChange={e=>setPin(e.target.value)}/></label>}
      </>}
      {message && <p role="status">{message}</p>}
      <footer className="flex justify-end gap-3">
        <button onClick={close} className="rounded-lg border px-4 py-2">Close</button>
        {mode==='draft' && <button disabled={saving||!validPrices(prices)||!pin} onClick={save}
          className="rounded-lg bg-[#0d1b3e] px-4 py-2 text-white disabled:opacity-50">{saving?'Saving…':'Save draft'}</button>}
      </footer>
    </section>
  </dialog>
}
