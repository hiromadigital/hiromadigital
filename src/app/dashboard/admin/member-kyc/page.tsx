'use client'
import {useState,useEffect} from 'react'
type Row={pending:number;username:string;full_name:string;submitted_at:string}
type Review={username:string;full_name:string;doc_type:string;birthday:string;number:string;id:string;selfie:string;version:string}
async function request(body:object){
 const res=await fetch('/api/admin/member-kyc',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),cache:'no-store'})
 const data=await res.json().catch(()=>null)
 if(!res.ok)throw Error(data?.error||'Admin access required or review unavailable.')
 return data
}
export default function MemberKyc(){
 const [rows,list]=useState<Row[]>([])
 const [item,open]=useState<Review>()
 const [busy,setBusy]=useState(false)
 const [error,fail]=useState('')
 const [checked,check]=useState(false)
 async function run(step:string,username?:string){
   setBusy(true);fail('')
   try{
     if(step==='open'){check(false);open({...await request({step,username}),username});return}
     if(step!=='list'){
       await request({step,username:item?.username,version:item?.version,checked})
       window.dispatchEvent(new Event('kyc-reviewed'))
     }
     open(undefined)
     list((await request({step:'list'})).rows)
   }catch(e){fail((e as Error).message)}
   finally{setBusy(false)}
 }
 useEffect(()=>{void run('list')},[])
 useEffect(()=>{
   if(item||busy)return
   const refresh=()=>{if(!document.hidden)void run('list')}
   window.addEventListener('kyc-changed',refresh)
   return ()=>window.removeEventListener('kyc-changed',refresh)
 },[item,busy])
 useEffect(()=>{
   const hide=()=>{if(document.hidden)open(undefined)}
   document.addEventListener('visibilitychange',hide)
   return ()=>document.removeEventListener('visibilitychange',hide)
 },[])
 return <main className="mx-auto max-w-4xl space-y-4 p-4 text-[#0d2046]">
   <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#0d2046] p-5 text-white">
     <div><h1 className="text-2xl font-bold">KYC Requests</h1>
       <p className="mt-1 text-sm text-slate-200">Review the oldest submissions first. Photos expire after 7 days.</p>
     </div>
     {!item&&!error&&(!busy||rows.length>0)&&<span role="status" className="rounded-full bg-white px-4 py-2 font-bold text-[#0d2046]">{rows[0]?.pending??0} pending</span>}
   </header>
   {!item&&<p className="text-sm">Submitted in Philippine time · Refreshes every 30 seconds{rows[0]?.pending>50?' · Showing the oldest 50 requests':''}</p>}
   {error&&<p role="alert" className="text-red-800">{error}</p>}
   <button disabled={busy} className="underline" onClick={()=>void run('list')}>{item?'Close review':'Refresh queue'}</button>
   {item?<section className="space-y-4 rounded-2xl bg-white p-5">
     <strong>{item.full_name} · @{item.username} · {item.birthday}</strong>
     <p>{item.doc_type} · {item.number}</p>
     <div className="grid gap-3">{[item.id,item.selfie].map((photo,i)=><img key={i} alt={i?'Selfie holding the same ID':'ID document'} src={'data:image/jpeg;base64,'+photo} className="w-full rounded-lg"/>)}</div>
     <p>Check the document for tampering and expiry. If uncertain, request a new submission or confirm in person. Do not save copies.</p>
     <label className="block"><input type="checkbox" checked={checked} onChange={e=>check(e.target.checked)}/> I checked the legal name, date of birth, ID type and number, and matched the face and document in both photos.</label>
     <button className="rounded-xl bg-emerald-800 px-4 py-3 text-white disabled:opacity-40" disabled={!checked||busy} onClick={()=>void run('approve')}>Approve identity</button>
     <button className="ml-3 rounded-xl border p-3" disabled={busy} onClick={()=>void run('retry')}>Request new photos</button>
   </section>:rows.map(r=><button className="block w-full rounded-xl bg-white p-4 text-left" disabled={busy} key={r.username} onClick={()=>void run('open',r.username)}>{r.full_name} · @{r.username} · {new Date(r.submitted_at).toLocaleString('en-PH',{timeZone:'Asia/Manila'})} →</button>)}
   {busy?'Loading…':!item&&!rows.length&&!error?'No pending ID reviews.':null}
 </main>
}
