'use client'
import {useState,useEffect} from 'react'

type Receipt={name:string;units:number;price:number;submitted_at:string;approved:boolean|null}
export default function OutletReceipts({legacy=false}:{legacy?:boolean}){
 const [rows,setRows]=useState<Receipt[]>()
 const [amount,setAmount]=useState(0)
 const [failed,setFailed]=useState(false)
 useEffect(()=>{
  const ctrl=new AbortController()
  async function refresh(){
   if(document.hidden)return
   try{
    const res=await fetch('/api/v3/affiliate-history?view='+(legacy?'legacy':'receipts'),{cache:'no-store',signal:ctrl.signal})
    if(!res.ok)throw Error()
    const data=await res.json()
    if(legacy)setAmount(Number(data.earned))
    else setRows(data)
    setFailed(false)
   }catch{if(!ctrl.signal.aborted)setFailed(true)}
  }
  void refresh()
  document.addEventListener('visibilitychange',refresh)
  const timer=setInterval(refresh,30000)
  return ()=>{ctrl.abort();clearInterval(timer);document.removeEventListener('visibilitychange',refresh)}
 },[legacy])
 if(legacy)return amount>0?<aside className="mb-4 rounded-xl bg-blue-950 p-4 text-white">Verified V3 referral credits · ₱{amount.toLocaleString('en-PH')} · Tracked separately from your wallet. Withdrawals are not enabled.</aside>:null
 if(failed)return <p role="alert">Receipt status unavailable. Refresh to retry.</p>
 return <div className="space-y-3">
   <h2 className="font-bold">Loyalty checkout receipts</h2>
   <p className="text-sm">Stamps and credits post when the outlet completes your sale. If your receipt is missing, contact the selling outlet before paying again.</p>
   {!rows?'Loading…':!rows.length?'No receipts yet.':rows.map((r,i)=><article className="border-t py-3" key={i}>
    <strong>{r.name} · {r.units} × ₱{r.price}</strong>
    <p>{new Date(r.submitted_at).toLocaleString('en-PH',{timeZone:'Asia/Manila'})} · {r.approved===null?'Pending review':r.approved?'Verified':'Rejected · Contact the outlet'}</p>
   </article>)}
 </div>
}
