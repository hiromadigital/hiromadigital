'use client'
import {useState,useEffect} from 'react'
type Product={id:string;name:string;units:number}
export default function HQStock({admin=false,onSuccess,onClose}:{admin?:boolean;onSuccess:()=>void;onClose:()=>void}){
 const [products,set]=useState<Product[]>()
 const [units,change]=useState<Record<string,string>>({})
 const [source,choose]=useState('production')
 const [reference,ref]=useState('')
 const [notes,note]=useState('')
 const [error,fail]=useState('')
 const [saved,save]=useState('')
 const [busy,wait]=useState(false)
 const endpoint='/api/headquarters/stock'
 useEffect(()=>{
   const c=new AbortController()
   fetch(endpoint,{cache:'no-store',signal:c.signal}).then(async r=>{
     if(!r.ok)throw Error()
     set((await r.json()).products)
   }).catch(()=>{if(!c.signal.aborted)fail('Unable to load HQ products. Reopen to retry.')})
   return ()=>c.abort()
 },[])
 const items=(products||[]).map(p=>({product_id:p.id,quantity:Number(units[p.id]||0)})).filter(i=>i.quantity>0)
 const total=items.reduce((s,i)=>s+i.quantity,0)
 const field='w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-base'
 async function submit(){
   if(busy||!total||!window.confirm('Add '+total+' units to shared Sogod HQ stock under '+reference.trim()+'? Enter this delivery only once.'))return
   wait(true);fail('')
   try{
     const res=await fetch(admin?'/api/admin/inventory':endpoint,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({items,source_type:source,source_reference:reference.trim(),notes})})
     const result=await res.json()
     if(!res.ok){fail(result.error||'Check your source reference.');return}
     save(result.reference_number);onSuccess()
   }catch{fail('Connection interrupted. Check the receipt ledger or retry using the same reference.')}
   finally{wait(false)}
 }
 return <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/65 p-3 text-sm text-[#102449]">
 <form role="dialog" aria-modal="true" aria-label="Receive HQ stock" className="flex max-h-[94dvh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl bg-white shadow-xl" onSubmit={e=>{e.preventDefault();void submit()}}>
   <header className="flex items-center justify-between bg-[#0d2046] p-5 text-white">
     <div><p className="text-xs font-bold uppercase tracking-widest text-amber-200">Admin · Sogod HQ</p><h2 className="text-xl font-bold">Receive shared stock</h2></div>
     <button type="button" disabled={busy} onClick={onClose} className="rounded-lg border border-white/40 p-2">{saved?'Done':'Cancel'}</button>
   </header>
   {saved?<p role="status" className="p-6 font-semibold text-emerald-900">Received {total} units · {saved}. Both dashboards share this stock.</p>:<>
   <fieldset className="min-h-0 space-y-4 overflow-y-auto p-4 sm:p-6" disabled={busy}>
     <p>Enter only the units being added. Use the same reference for the same delivery at either counter.</p>
     <div className="grid gap-3 sm:grid-cols-2">
       <label>Source<select className={field} value={source} onChange={e=>choose(e.target.value)}>
         <option value="production">Production</option><option value="supplier_purchase">Supplier purchase</option><option value="approved_adjustment">Approved stock count / adjustment</option>
       </select></label>
       <label>Batch or receipt reference<input className={field} value={reference} required minLength={3} maxLength={120} onChange={e=>ref(e.target.value)}/></label>
     </div>
     <label className="block">Notes {source==='approved_adjustment'?'(required)':'(optional)'}<input className={field} required={source==='approved_adjustment'} maxLength={500} value={notes} onChange={e=>note(e.target.value)}/></label>
     <div className="sticky top-0 grid grid-cols-[1fr_70px_84px] rounded-lg bg-slate-100 p-2 font-semibold"><span>Product</span><span>In HQ</span><span>Qty to add</span></div>
     {!products&&!error&&<p>Loading…</p>}
     {products?.map(p=><label key={p.id} className="grid grid-cols-[1fr_70px_84px] items-center border-b border-slate-100 px-2 pb-2"><strong className="break-words pr-2 text-xs">{p.name}</strong><span>{p.units}</span><input className={field} aria-label={p.name} inputMode="numeric" type="number" min={0} max={1000000} placeholder="0" value={units[p.id]??''} onChange={e=>change({...units,[p.id]:e.target.value})}/></label>)}
   </fieldset>
   <footer className="border-t p-4">
     {error&&<p role="alert" className="mb-2 text-red-800">{error}</p>}
     <button disabled={busy||!total||!products||reference.trim().length<3} className="w-full rounded-xl bg-[#102449] py-3 font-semibold text-white disabled:opacity-40">{busy?'Saving…':'Add '+total+' units · '+items.length+' products'}</button>
   </footer></>}
 </form></div>
}
