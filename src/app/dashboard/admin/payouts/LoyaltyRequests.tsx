'use client'
import {PayoutContext} from './PendingPayouts'
import {useContext,useCallback,useEffect,useState} from 'react'
type Row={id:string;username:string;full_name:string;amount:number;requested_at:string;state:string;destination:string|null;mine:boolean;note:string|null}
type Account={method_id:string;type:string;last4:string;username:string;full_name:string;id:string|null;amount:number|null;state:string|null;requested_at:string|null}
const money=new Intl.NumberFormat('en-PH',{style:'currency',currency:'PHP'})
const date=(value:string)=>new Date(value).toLocaleString('en-PH',{timeZone:'Asia/Manila'})+' PHT'
const method=(a:Account)=>(a.type==='gcash'?'GCash':a.type.replaceAll('_',' '))+' •••• '+a.last4
export default function LoyaltyRequests(){
 const [rows,set]=useState<Row[]>([])
 const [accounts,setAccounts]=useState<Account[]>([])
 const [selected,select]=useState<Row|Account|null>(null)
 const [query,search]=useState('')
 const matches=(r:Account|Row)=>(r.full_name+' @'+r.username).toLowerCase().includes(query.trim().toLowerCase())
 const visible=rows.filter(matches)
 const approved=accounts.filter(matches)
 const [busy,wait]=useState(false)
 const [error,fail]=useState('')
 const run=useCallback(async(step='list',r?:Row)=>{
   let detail=''
   if(r){
     if(step==='processing'){
       if(!confirm('Claim this request for manual payout? No money will be sent automatically.'))return
     }else{
       detail=prompt(step==='paid'?'Only after confirming the transfer, enter the unique payment reference.':'Confirm no money was sent. Enter the reason visible to the member.')?.trim()||''
       if(detail.length<4||detail.length>120){fail('Use 4–120 characters. No change made.');return}
       if(!confirm('Mark ₱'+r.amount+' for @'+r.username+' as '+step+'?'))return
     }
   }
   select(null);wait(true);fail('')
   try{
     for(const action of step==='list'?['list']:[step,'list']){
       const res=await fetch('/api/admin/loyalty-withdrawals',{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({step:action,id:r?.id,detail})})
       if(!res.ok)throw Error()
       if(action==='list'){
         const data=await res.json()
         set(data.rows)
         setAccounts(data.accounts??[])
       }
       else window.dispatchEvent(new Event('payout-reviewed'))
     }
   }catch{set([]);setAccounts([]);fail('Could not confirm the queue. Refresh and verify the transfer status before proceeding.')}
   finally{wait(false)}
 },[])
 const pending=useContext(PayoutContext)?.loyalty
 useEffect(()=>{void run()},[run,pending])
 return <section className="mb-6 space-y-3 rounded-2xl bg-white p-5 text-sm text-[#102548]">
   <div className="flex flex-wrap justify-between gap-2"><h2 className="font-bold">Loyalty withdrawals · ₱100 minimum</h2><button disabled={busy} className="underline" onClick={()=>run()}>Refresh</button></div>
   <p>Members can request a payout anytime. Reseller cutoffs do not apply. Claim before sending funds manually. Record payment only after confirming the transfer.</p>
   <input type="search" aria-label="Search loyalty withdrawals and accounts" value={query} onChange={e=>search(e.target.value)} placeholder="Search loyalty member or username" className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3"/>
   {error?<p role="alert">{error}</p>:busy?'Loading…':!visible.length?(query?'No matching withdrawals.':'No withdrawal requests yet.'):null}
   <div className="max-h-96 overflow-auto">{visible.map(r=><div key={r.id} className="space-y-2 border-t py-3">
     <button className="flex w-full flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 p-3 text-left hover:bg-blue-50" onClick={()=>select(r)}>
       <span><strong>{r.full_name} · @{r.username}</strong><br/>{date(r.requested_at)}</span>
       <span className="font-semibold">{money.format(r.amount)} · {r.state} · <span className="text-blue-800 underline">View details</span></span>
     </button>
     {r.destination&&<p className="break-all">{r.destination}</p>}
     {r.note&&<p>{r.note}</p>}
     <fieldset className="flex flex-wrap gap-4 font-semibold" disabled={busy}>
       {r.state==='pending'&&<button onClick={()=>run('processing',r)}>Claim for payment</button>}
       {r.state==='processing'&&r.mine&&<button onClick={()=>run('paid',r)}>Record completed transfer</button>}
       {(r.state==='pending'||(r.state==='processing'&&r.mine))&&<button className="text-red-800" onClick={()=>run('rejected',r)}>Reject and release</button>}
     </fieldset>
   </div>)}</div>
   {!error&&!busy&&<div className="border-t border-slate-200 pt-4">
     <h3 className="font-bold">Approved accounts ({approved.length})</h3>
     <p className="mb-3 text-xs text-slate-600">Account approval allows a member to request a withdrawal. Only submitted requests appear above.</p>
     <div className="max-h-60 space-y-2 overflow-auto">
       {approved.map(a=><button key={a.method_id} onClick={()=>select(a)} className="flex w-full flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 p-3 text-left hover:bg-blue-50">
         <span><strong>{a.full_name}</strong> @{a.username}<br/>{method(a)}</span>
         <span>{a.amount==null?'No withdrawal requested':'Latest request · '+money.format(a.amount)+' · '+a.state}<br/><span className="font-semibold text-blue-800 underline">View details</span></span>
       </button>)}
     </div>
   </div>}
   {selected&&<dialog ref={d=>{if(d&&!d.open)d.showModal()}} onCancel={()=>select(null)} aria-labelledby="withdraw-title" className="m-auto w-[min(94vw,460px)] rounded-3xl text-[#102548] shadow-xl backdrop:bg-slate-950/60">
     <header className="bg-[#102548] p-5 text-white">
       <p className="text-xs font-bold uppercase tracking-widest text-amber-300">{'method_id' in selected?'Approved payout account':'Withdrawal details'}</p>
       <h3 id="withdraw-title" className="mt-2 text-xl font-bold">{selected.full_name}</h3>@{selected.username}
     </header>
     <div className="space-y-4 p-5">
       {'method_id' in selected&&<p>{method(selected)} · Approved</p>}
       <div className="rounded-xl bg-slate-50 p-4">
         <p>{'method_id' in selected?'Latest amount requested on this account':'Amount requested'}</p>
         <strong className="text-xl">{selected.amount==null?'No withdrawal requested':money.format(selected.amount)}</strong>
       </div>
       {selected.requested_at?<div className="space-y-2">
         <p className="capitalize">Status · {selected.state}</p>
         <p>Submitted · {date(selected.requested_at)}</p>
         <p className="break-all text-xs">Request ID · {selected.id}</p>
         {'destination' in selected&&selected.destination&&<p className="break-all">{selected.destination}</p>}
         {'note' in selected&&selected.note&&<p>{selected.note}</p>}
       </div>:<p>The member can submit a request from My Wallet → Withdrawals once eligible. No funds are due on this account yet.</p>}
       <button className="w-full rounded-xl bg-[#102548] py-3 font-semibold text-white" onClick={()=>select(null)}>Close</button>
     </div>
   </dialog>}
 </section>
}
