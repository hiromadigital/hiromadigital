'use client'
import MemberDetails from '../MemberDetails'
import PhotoViewer from './PhotoViewer'
import {useState,useEffect,useRef} from 'react'
type Row={reviewed_at?:string;username:string;full_name:string;submitted_at:string}
type Review={username:string;full_name:string;doc_type:string;birthday:string;number:string;id:string;selfie:string;version:string}
async function request(body:object){
 const res=await fetch('/api/admin/member-kyc',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),cache:'no-store'})
 const data=await res.json().catch(()=>null)
 if(!res.ok)throw Error(data?.error||'Admin access required or review unavailable.')
 return data
}
export default function MemberKyc(){
 const [queue,list]=useState<{rows:Row[];verified:Row[];pending:number;approved:number;page:number}>()
 const [verified,switchTab]=useState(false)
 const [profile,show]=useState<Row>()
 const page=queue?.page??1
 const rows=(verified?queue?.verified:queue?.rows)??[]
 const [item,open]=useState<Review>()
 const [busy,setBusy]=useState(false)
 const [error,fail]=useState('')
 const [photo,select]=useState<'id'|'selfie'>('id')
 const modal=useRef<HTMLDialogElement>(null)
 const generation=useRef(0)
 const [checked,check]=useState(false)
 async function run(step:string,username?:string,nextPage=page){
   setBusy(true);fail('')
   try{
     if(step==='open'){
       const version=++generation.current
       const result=await request({step,username})
       if(document.hidden||version!==generation.current)return
       check(false);select('id');open({...result,username});return
     }
     if(step!=='list'){
       await request({step,username:item?.username,version:item?.version,checked})
       window.dispatchEvent(new Event('kyc-reviewed'))
     }
     open(undefined)
     list(await request({step:'list',page:nextPage}))
   }catch(e){fail((e as Error).message)}
   finally{setBusy(false)}
 }
 useEffect(()=>{void run('list')},[])
 useEffect(()=>{
   if(item||busy)return
   const refresh=()=>{if(!document.hidden)void run('list')}
   window.addEventListener('kyc-changed',refresh)
   return ()=>window.removeEventListener('kyc-changed',refresh)
 },[item,busy,page])
 useEffect(()=>{
   if(item)modal.current?.showModal()
   const hide=()=>{if(document.hidden){generation.current++;open(undefined)}}
   document.addEventListener('visibilitychange',hide)
   return ()=>document.removeEventListener('visibilitychange',hide)
 },[item])
 const pending=queue?.pending??0
 const alert=error&&<p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-900">{error}</p>
 return <main className="mx-auto max-w-5xl space-y-5 px-1 py-3 text-[#0d2046] sm:p-5">
   <header className="flex flex-wrap items-center justify-between gap-4 rounded-3xl bg-gradient-to-br from-[#091633] to-[#18416a] p-6 text-white shadow-md sm:p-8">
     <div>
       <p className="text-xs font-bold uppercase tracking-[.18em] text-amber-300">Member verification</p>
       <h1 className="my-2 text-3xl font-bold">KYC Requests</h1>
       <p className="text-sm text-slate-200">Review the oldest requests first. Photos expire after 7 days.</p>
     </div>
     <div role="status" className="flex items-center gap-3 rounded-2xl border border-white/20 bg-white/10 px-5 py-3">
       <strong className="text-3xl tabular-nums text-amber-200">{!queue?'—':pending}</strong>
       <span className="text-sm font-semibold">Awaiting review</span>
     </div>
   </header>
   {profile&&<MemberDetails member={profile} owner close={()=>show(undefined)}/>}
   {!item&&alert}
   <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
     <div className="flex flex-wrap items-center justify-between gap-3 p-5">
       <div><div className="mb-2 inline-flex rounded-xl bg-slate-100 p-1 text-sm font-bold">
         {[false,true].map(value=><button key={String(value)} aria-pressed={value} disabled={busy}
           onClick={()=>switchTab(value)} className={'rounded-lg px-3 py-2 '+(verified===value?(value?'bg-emerald-800 text-white':'bg-[#0d2046] text-white'):'text-slate-600')}>
           {value?'Verified':'Pending'} · {queue?(value?queue.approved:pending):'—'}
         </button>)}
       </div>
         <p className="text-xs text-slate-600">Philippine time · Updates every 30 seconds{!verified&&pending>50?' · Oldest 50 shown':''}</p>
       </div>
       <button disabled={busy} className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold hover:bg-slate-50" onClick={()=>void run('list')}>↻ Refresh</button>
     </div>
     {rows.map(r=><button key={r.username} disabled={busy} aria-haspopup="dialog" onClick={()=>verified?show(r):void run('open',r.username)}
       className="group flex w-full flex-wrap items-center gap-3 border-t border-slate-100 px-5 py-5 text-left hover:bg-blue-50/60 sm:gap-5">
       <span aria-hidden className="grid size-11 place-items-center rounded-full bg-[#e9eff9] font-bold">{r.full_name.trim().split(/\s+/).slice(0,2).map(w=>w[0]).join('').toUpperCase()}</span>
       <span className="min-w-0 flex-[1_1_55%] break-words sm:flex-1"><strong className="block">{r.full_name}</strong><span className="text-sm text-slate-600">@{r.username}</span></span>
       <span className="mr-auto text-sm"><span className="block text-xs text-slate-500">{verified?'Approved':'Submitted'}</span>
         {verified&&!r.reviewed_at?'Date unavailable':<time dateTime={r.reviewed_at??r.submitted_at}>{new Date(r.reviewed_at??r.submitted_at).toLocaleString('en-PH',{timeZone:'Asia/Manila',dateStyle:'medium',timeStyle:'short'})}</time>}</span>
       <span className="rounded-xl bg-[#0d2046] px-4 py-2.5 text-sm font-semibold text-white group-hover:bg-[#214575]">{verified?'View details →':'Review →'}</span>
     </button>)}
     {!rows.length&&!error&&<p className="border-t border-slate-100 p-8 text-center text-slate-600">{busy?'Loading requests…':verified?'No verified members on this page.':'All caught up. No pending requests.'}</p>}
     {verified&&queue&&(page>1||queue.approved>20)&&<footer className="flex items-center justify-between border-t border-slate-100 p-4 text-sm">
       <button disabled={busy||page===1} onClick={()=>void run('list',undefined,page-1)}>Previous</button>
       Page {page}
       <button disabled={busy||page*20>=queue.approved} onClick={()=>void run('list',undefined,page+1)}>Next</button>
     </footer>}
   </section>
   {item&&<dialog ref={modal} aria-labelledby="review-title" onCancel={e=>{if(busy)e.preventDefault()}} onClose={()=>{open(undefined);fail('')}}
     className="fixed inset-0 m-auto max-h-[94dvh] w-[95vw] max-w-4xl overflow-y-auto overscroll-contain rounded-3xl bg-white text-[#0d2046] shadow-2xl backdrop:bg-[#040e26]/70 backdrop:backdrop-blur-sm">
     <header className="sticky top-0 z-10 flex items-center justify-between gap-3 bg-[#0d2046] px-5 py-4 text-white">
       <div className="min-w-0"><p className="text-xs font-semibold uppercase tracking-widest text-amber-300">Identity review</p>
       <h2 id="review-title" className="break-words text-lg font-bold">{item.full_name}</h2></div>
       <button disabled={busy} aria-label="Close review" onClick={()=>modal.current?.close()} className="size-10 shrink-0 rounded-full bg-white/10 text-2xl hover:bg-white/20">×</button>
     </header>
     <div className="space-y-4 p-4 sm:p-6">
       <dl className="grid grid-cols-2 gap-3 rounded-2xl bg-slate-50 p-4 text-sm sm:grid-cols-4">
         {[['Username','@'+item.username],['Date of birth',item.birthday],['ID type',item.doc_type],['ID number',item.number]].map(([label,value])=><div key={label}><dt className="text-xs text-slate-600">{label}</dt><dd className="break-words font-semibold">{value}</dd></div>)}
       </dl>
       <div className="flex items-center justify-between gap-2">
         <div role="group" aria-label="Choose photo" className="flex rounded-xl bg-slate-100 p-1">
           {(['id','selfie'] as const).map(key=><button key={key} aria-pressed={photo===key} onClick={()=>{select(key)}} className={'rounded-lg px-4 py-2 text-sm font-bold '+(photo===key?'bg-[#0d2046] text-white shadow':'text-slate-600')}>{key==='id'?'Valid ID':'Selfie'}</button>)}
         </div>
         <span className="text-xs text-slate-600">Zoom to pan</span>
       </div>
       <PhotoViewer photo={photo} src={item[photo]}/>
       <p className="text-sm text-slate-600">{photo==='id'?'Check the details, expiration date and signs of tampering.':'Match the face and the ID in the selfie to the document.'} Do not save copies.</p>
       <label className="flex items-start gap-3 text-sm font-medium"><input className="mt-0.5 size-4 shrink-0" type="checkbox" checked={checked} onChange={e=>check(e.target.checked)}/>I checked the legal name, date of birth, ID type and number, and matched the face and document in both photos.</label>
       {alert}
       <div className="flex flex-wrap justify-end gap-3 border-t border-slate-200 pt-4">
         <button className="rounded-xl border border-slate-300 px-4 py-3 text-sm font-bold" disabled={busy} onClick={()=>void run('retry')}>Request new photos</button>
         <button className="rounded-xl bg-emerald-800 px-5 py-3 text-sm font-bold text-white disabled:opacity-40" disabled={!checked||busy} onClick={()=>void run('approve')}>Approve identity</button>
       </div>
     </div>
   </dialog>}
 </main>
}
