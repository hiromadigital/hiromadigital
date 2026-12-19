'use client'
import {useState,useEffect,useRef} from 'react'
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
 const pane=useRef<HTMLDivElement>(null)
 const details=useRef<HTMLFieldSetElement>(null)
 const dialog=useRef<HTMLDialogElement>(null)
 const [search,setSearch]=useState('')
 const visible=products?.filter(p=>p.name.toLowerCase().includes(search.trim().toLowerCase()))
 const adjustment=source==='approved_adjustment'
 const endpoint='/api/headquarters/stock'
 useEffect(()=>{
   const modal=dialog.current!
   modal.showModal()
   const previous=document.body.style.overflow
   document.body.style.overflow='hidden'
   const c=new AbortController()
   fetch(endpoint,{cache:'no-store',signal:c.signal}).then(async r=>{
     if(!r.ok)throw Error()
     set((await r.json()).products)
   }).catch(()=>{if(!c.signal.aborted)fail('Unable to load HQ products. Reopen to retry.')})
   return ()=>{
     c.abort()
     modal.close()
     document.body.style.overflow=previous
   }
 },[])
 const items=(products||[]).map(p=>({product_id:p.id,quantity:Number(units[p.id]||0)})).filter(i=>i.quantity>0)
 const total=items.reduce((s,i)=>s+i.quantity,0)
 const field='mt-1 block min-w-0 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base font-normal focus:outline-2 focus:outline-blue-700'
 const ready=total>0&&reference.trim().length>=3&&(!adjustment||notes.trim().length>=3)
 const summary=total.toLocaleString()+' unit'+(total===1?'':'s')+' across '+items.length+' product'+(items.length===1?'':'s')
 async function submit(){
   if(busy||!ready||!window.confirm('Add '+total+' units to shared Sogod HQ stock under '+reference.trim()+'? Enter this delivery only once.'))return
   wait(true);fail('')
   try{
     const res=await fetch(admin?'/api/admin/inventory':endpoint,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({items,source_type:source,source_reference:reference.trim(),notes})})
     const result=await res.json()
     if(!res.ok){fail(result.error||'Check your source reference.');return}
     save(result.reference_number);onSuccess()
   }catch{fail('Connection interrupted. Check the receipt ledger or retry using the same reference.')}
   finally{wait(false)}
 }
 return <dialog ref={dialog} aria-labelledby="hq-title" onCancel={e=>{e.preventDefault();if(!busy)onClose()}}
   className="m-auto w-full max-w-5xl max-h-none overflow-hidden bg-white p-0 text-sm text-[#102449] shadow-2xl backdrop:bg-slate-950/65 sm:w-[96vw] sm:rounded-3xl">
   <form className="flex max-h-dvh min-h-0 flex-col sm:max-h-[94dvh]" onSubmit={e=>{e.preventDefault();void submit()}}>
     <header className="flex shrink-0 items-center justify-between gap-2 bg-[#0d2046] px-4 py-3 text-white sm:px-6">
       <div><p className="text-[10px] font-bold uppercase tracking-widest text-amber-200">Admin · Sogod HQ</p>
         <h2 id="hq-title" className="text-lg font-bold sm:text-xl">Receive shared stock</h2></div>
       <button type="button" disabled={busy} onClick={onClose} className="rounded-lg border border-white/40 px-3 py-2">{saved?'Done':'Cancel'}</button>
     </header>
     {saved?<p role="status" className="overflow-auto p-6 font-semibold text-emerald-900">Received {summary} · {saved}. Both dashboards share this stock.</p>:<>
       <div ref={pane} className="min-h-0 flex-auto overflow-y-auto overscroll-contain px-4 pb-4 sm:px-6">
         <fieldset ref={details} disabled={busy} className="grid min-w-0 gap-3 py-4 text-xs font-semibold sm:grid-cols-2 lg:grid-cols-3">
           <label className="min-w-0">Source<select className={field} value={source} onChange={e=>choose(e.target.value)}>
             <option value="production">Production</option><option value="supplier_purchase">Supplier purchase</option><option value="approved_adjustment">Approved stock count / adjustment</option>
           </select></label>
           <label>Batch or receipt reference<input className={field} placeholder="At least 3 characters" value={reference} required minLength={3} maxLength={120} onChange={e=>ref(e.target.value)}/></label>
           <label className="sm:col-span-2 lg:col-span-1">Notes {adjustment?'(required)':'(optional)'}<input className={field} required={adjustment} minLength={adjustment?3:undefined} maxLength={500} value={notes} onChange={e=>note(e.target.value)}/></label>
           <p className="col-span-full font-normal text-slate-600">Enter each delivery once. Use the same reference at either counter if you retry.</p>
         </fieldset>
         <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-y border-slate-200 bg-white py-2 [@media(max-height:450px)]:static">
           <strong className="shrink-0 text-xs sm:text-sm" aria-live="polite">{products?(search.trim()?visible?.length+' of ':'')+products.length+' products':'Products'}</strong>
           <input aria-label="Search products" type="search" placeholder="Search products" value={search} disabled={busy}
             onKeyDown={e=>{if(e.key==='Enter')e.preventDefault()}}
             onChange={e=>{setSearch(e.target.value);if(pane.current&&details.current)pane.current.scrollTop=details.current.offsetHeight}}
             className="min-w-0 w-full max-w-xs rounded-lg border border-slate-300 px-3 py-2 text-base"/>
         </div>
         {!products&&!error&&<p className="py-6">Loading products…</p>}
         {visible?.length===0&&<p className="py-6 text-center">{products?.length?'No matches. Clear your search to see all products.':'No active physical products.'}</p>}
         <div className="grid gap-x-6 md:grid-cols-2">
           {visible?.map(p=><label key={p.id} className={`flex min-w-0 items-center justify-between gap-2 border-b border-slate-200 px-2 py-1.5 focus-within:bg-blue-50 ${Number(units[p.id])>0?'bg-emerald-50':''}`}>
             <span className="min-w-0"><strong className="block text-xs [overflow-wrap:anywhere] sm:text-sm">{p.name}</strong>
               <span className="text-xs text-slate-600">In HQ · {p.units.toLocaleString()}</span></span>
             <span className="flex shrink-0 items-center gap-2 text-xs text-slate-600">Add
               <input aria-label={p.name} disabled={busy} inputMode="numeric" type="number" min={0} max={1000000} placeholder="0"
                 className="w-20 scroll-mt-20 rounded-lg border border-slate-300 bg-white p-2 text-center text-base font-semibold text-[#102449] focus:outline-2 focus:outline-blue-700 sm:w-24"
                 value={units[p.id]??''} onChange={e=>{const v=e.target.value;if(/^\d*$/.test(v)&&Number(v)<=1000000)change({...units,[p.id]:v})}}/>
             </span>
           </label>)}
         </div>
       </div>
       <footer className="shrink-0 border-t border-slate-200 bg-slate-50 px-4 py-3 sm:px-6">
         {error&&<p role="alert" className="mb-2 text-red-800">{error}</p>}
         <div className="flex items-center justify-between gap-3">
           <span className="text-xs font-semibold sm:text-sm" aria-live="polite">{summary}{search.trim()&&<span className="block text-xs font-normal">Includes hidden rows</span>}</span>
           <button type="submit" disabled={busy||!ready} className="shrink-0 rounded-xl bg-[#102449] px-5 py-3 font-semibold text-white disabled:opacity-40">{busy?'Saving…':'Add stock'}</button>
         </div>
       </footer>
     </>}
   </form>
 </dialog>
}
