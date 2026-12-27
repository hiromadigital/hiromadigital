'use client'
import {useEffect,useState} from 'react'
import PaymentMethods from './payment-methods/page'

type Summary={
  eligible:boolean;verified:boolean;pin:boolean;available:number;accountMode:boolean
  methods:{id:string;label:string}[]
  history:{id:string;state:string;amount:number;requested_at:string;note:string|null}[]
}
const button='rounded-xl bg-[#102548] px-4 py-3 font-semibold text-white disabled:opacity-50'
const field='mt-1 block w-full rounded-xl border border-slate-300 bg-white p-3 text-base'
const endpoint='/api/v3/withdrawals'
export default function Withdrawals({refresh,mode='embedded'}:{refresh?:()=>void;mode?:'embedded'|'methods'|'history'|'withdraw'}){
 const methods=mode==='methods'
 const history=mode==='history'
 const [data,set]=useState<Summary>()
 const [amount,change]=useState('')
 const [pin,enter]=useState('')
 const [confirm,repeat]=useState('')
 const [account,select]=useState('')
 const [manage,toggle]=useState(methods)
 const [busy,wait]=useState(false)
 const [error,fail]=useState('')
 const [notice,say]=useState('')
 const [version,reload]=useState(0)
 useEffect(()=>{
   const ctrl=new AbortController()
   async function load(){
     try{
       const res=await fetch(endpoint,{cache:'no-store',signal:ctrl.signal})
       if(!res.ok)throw Error()
       const body:Summary=await res.json()
       if(!ctrl.signal.aborted)set(body)
     }catch{if(!ctrl.signal.aborted)fail('Unable to load withdrawal details. Refresh to try again.')}
   }
   void load()
   const timer=setInterval(load,30000)
   return ()=>{ctrl.abort();clearInterval(timer)}
 },[version])
 const open=data?.history.some(r=>['pending','processing'].includes(r.state))
 const enough=!!data&&data.available>=100
 const valid=/^\d+$/.test(amount)&&Number(amount)>=100&&Number(amount)<=Number(data?.available)&&data?.methods.some(m=>m.id===account)
 const digits=/^\d{6}$/.test(pin)
 function sync(){reload(n=>n+1);refresh?.()}
 async function submit(){
   if(!data||busy||!digits||!data.eligible||!data.verified||open)return
   if(data.pin?!valid:pin!==confirm)return
   if(data.pin&&!window.confirm('Request ₱'+amount+' to '+data.methods.find(m=>m.id===account)?.label+'? This amount will be reserved for review.'))return
   wait(true);fail('');say('')
   try{
     const res=await fetch(data.pin?endpoint:'/api/reseller/security-pin',{
       method:data.pin?'POST':'PATCH',headers:{'Content-Type':'application/json'},
       body:JSON.stringify(data.pin?{id:crypto.randomUUID(),amount:Number(amount),method:account,pin}:{action:'enable',new_pin:pin,confirm_pin:confirm})
     })
     const result=await res.json()
     if(!res.ok){fail(result.error||'Request failed. Refresh and check your history.');return}
     say(data.pin?'Withdrawal requested. The amount is reserved while Admin reviews it.':'Security PIN saved.')
     set(undefined);change('');select('')
   }catch{fail('Connection interrupted. Check your request history before retrying.')}
   finally{wait(false);enter('');repeat('');sync()}
 }
 if(data&&!data.eligible&&!data.history.length)return null
 return <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 text-sm text-[#102548]">
   <div className="flex items-center justify-between gap-2"><h2 className="text-lg font-bold">{methods?'Payout account setup':history?'Withdrawal history':'Loyalty withdrawals'}</h2>
     <button className="underline" disabled={busy} onClick={()=>{fail('');sync()}}>Refresh</button></div>
   {notice&&<p role="status" className="rounded-xl bg-emerald-50 p-3 text-emerald-900">{notice}</p>}
   {!data&&!error&&<p role="status">Loading wallet details…</p>}
   {history&&data&&!data.history.length&&<p>No withdrawal requests yet.</p>}
   {history&&!!data?.history.length&&<p>Latest 30 requests · Philippine time</p>}
   {!history&&data?.eligible&&<>
     {methods?<p>Add your GCash or bank account before you reach ₱100. Use your registered name.</p>:<>
       <p className="rounded-xl bg-[#0d2046] p-4 text-white">Available balance <strong className="ml-2 text-xl">₱{data.available.toLocaleString('en-PH')}</strong></p>
       <p>Minimum ₱100 in verified rewards. No personal purchase required.</p>
     </>}
     {!methods&&!enough&&!open&&<p className="rounded-xl bg-amber-50 p-3">₱{100-data.available} more in rewards to reach the minimum.</p>}
     {open?<p>A withdrawal is in progress. <a className="underline" href="#transactions">Check transaction history →</a></p>:!data.verified?
       <a className="block font-semibold underline" href="#verification">Check your email and KYC verification status →</a>:
       !data.accountMode?<p>Account payouts are temporarily unavailable.</p>:
       <fieldset disabled={busy} className="min-w-0 space-y-3">
        {!data.pin?<p>Create a six-digit security PIN. You will also need it when signing in with your password and changing payout accounts.</p>:
          <>{mode==='withdraw'?<a href="#payment-methods" className="font-semibold underline">Manage GCash or bank account →</a>:!methods&&<button className="font-semibold underline" onClick={()=>{toggle(!manage);enter('');sync()}}>{manage?'Back to withdrawal':'Manage GCash or bank account'}</button>}
          {manage?<PaymentMethods/>:!data.methods.length?<p>Add a payout account in your registered name and wait for admin approval.</p>:
           enough&&<>
             <label className="block">Approved payout account<select className={field} value={account} onChange={e=>select(e.target.value)}>
               <option value="">Select account</option>{data.methods.map(m=><option key={m.id} value={m.id}>{m.label}</option>)}
             </select></label>
             <label className="block">Withdrawal amount (₱100 to ₱{data.available})<input className={field} inputMode="numeric" value={amount} onChange={e=>change(e.target.value.replace(/\D/g,'').slice(0,9))}/></label>
           </>}</>}
        {(!data.pin||(!manage&&enough&&data.methods.length>0))&&<>
          <label className="block">Security PIN<input className={field} type="password" autoComplete="off" inputMode="numeric" value={pin} onChange={e=>enter(e.target.value.replace(/\D/g,'').slice(0,6))}/></label>
          {!data.pin&&<label className="block">Confirm PIN<input className={field} type="password" autoComplete="off" inputMode="numeric" value={confirm} onChange={e=>repeat(e.target.value.replace(/\D/g,'').slice(0,6))}/></label>}
          <button className={button} disabled={!digits||(data.pin?!valid:pin!==confirm)} onClick={submit}>{busy?'Saving…':data.pin?'Request withdrawal':'Save security PIN'}</button>
        </>}
       </fieldset>}
   </>}
   {error&&<p role="alert" className="text-red-800">{error}</p>}
   {(history||mode==='embedded')&&data?.history.map(r=><div className="border-t border-slate-200 pt-3" key={r.id}>
     <strong className="capitalize">₱{r.amount} · {r.state}</strong> · {new Date(r.requested_at).toLocaleString('en-PH',{timeZone:'Asia/Manila',dateStyle:'medium',timeStyle:'short'})}
     {r.note&&<p className="break-words">{r.state==='paid'?'Reference':'Reason'} · {r.note}</p>}
   </div>)}
 </section>
}
