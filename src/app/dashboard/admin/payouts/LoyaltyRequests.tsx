'use client'
import {PayoutContext} from './PendingPayouts'
import {useContext,useCallback,useEffect,useState} from 'react'
type Row={id:string;username:string;full_name:string;amount:number;requested_at:string;state:string;destination:string|null;mine:boolean;note:string|null}
export default function LoyaltyRequests(){
 const [rows,set]=useState<Row[]>([])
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
   wait(true);fail('')
   try{
     for(const action of step==='list'?['list']:[step,'list']){
       const res=await fetch('/api/admin/loyalty-withdrawals',{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({step:action,id:r?.id,detail})})
       if(!res.ok)throw Error()
       if(action==='list')set((await res.json()).rows)
       else window.dispatchEvent(new Event('payout-reviewed'))
     }
   }catch{set([]);fail('Could not confirm the queue. Refresh and verify the transfer status before proceeding.')}
   finally{wait(false)}
 },[])
 const pending=useContext(PayoutContext)?.loyalty
 useEffect(()=>{void run()},[run,pending])
 return <section className="mb-6 space-y-3 rounded-2xl bg-white p-5 text-sm text-[#102548]">
   <div className="flex flex-wrap justify-between gap-2"><h2 className="font-bold">Loyalty withdrawals · ₱100 minimum</h2><button disabled={busy} className="underline" onClick={()=>run()}>Refresh</button></div>
   <p>Members can request a payout anytime. Reseller cutoffs do not apply. Claim before sending funds manually. Record payment only after confirming the transfer.</p>
   {error?<p role="alert">{error}</p>:busy?'Loading…':!rows.length?'No requests yet.':null}
   <div className="max-h-96 overflow-auto">{rows.map(r=><div key={r.id} className="space-y-2 border-t py-3">
     <strong>{r.full_name} · @{r.username} · ₱{r.amount} · {r.state}</strong> · {new Date(r.requested_at).toLocaleString('en-PH')}
     {r.destination&&<p className="break-all">{r.destination}</p>}
     {r.note&&<p>{r.note}</p>}
     <fieldset className="flex flex-wrap gap-4 font-semibold" disabled={busy}>
       {r.state==='pending'&&<button onClick={()=>run('processing',r)}>Claim for payment</button>}
       {r.state==='processing'&&r.mine&&<button onClick={()=>run('paid',r)}>Record completed transfer</button>}
       {(r.state==='pending'||(r.state==='processing'&&r.mine))&&<button className="text-red-800" onClick={()=>run('rejected',r)}>Reject and release</button>}
     </fieldset>
   </div>)}</div>
 </section>
}
