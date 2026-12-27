'use client'
import {useEffect,useState} from 'react'
import PaymentMethods from './payment-methods/page'

type Summary={
  eligible:boolean;verified:boolean;pin:boolean;available:number;accountMode:boolean
  methods:{id:string;label:string}[]
  history:Payout[];hasMore:boolean
}
const button='rounded-xl bg-[#102548] px-4 py-3 font-semibold text-white disabled:opacity-50'
const field='mt-1 block w-full rounded-xl border border-slate-300 bg-white p-3 text-base'
const endpoint='/api/v3/withdrawals'
export default function Withdrawals({refresh,mode='embedded'}:{refresh?:()=>void;mode?:'embedded'|'methods'|'history'|'withdraw'|'payouts'}){
 const methods=mode==='methods'
 const payouts=mode==='payouts'
 const history=mode==='history'||payouts
 const [page,go]=useState(1)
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
       const res=await fetch(page===1?endpoint:endpoint+'?page='+page,{cache:'no-store',signal:ctrl.signal})
       if(!res.ok)throw Error()
       const body:Summary=await res.json()
       if(!ctrl.signal.aborted)set(body)
     }catch{if(!ctrl.signal.aborted)fail('Unable to load withdrawal details. Refresh to try again.')}
   }
   void load()
   const timer=setInterval(load,30000)
   return ()=>{ctrl.abort();clearInterval(timer)}
 },[version,page])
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
   <div className="flex items-center justify-between gap-2"><h2 className="text-lg font-bold">{methods?'Payout account setup':payouts?'Payout status':history?'Withdrawal history':'Loyalty withdrawals'}</h2>
     <button className="underline" disabled={busy} onClick={()=>{fail('');sync()}}>Refresh</button></div>
   {notice&&<p role="status" className="rounded-xl bg-emerald-50 p-3 text-emerald-900">{notice}</p>}
   {!data&&!error&&<p role="status">Loading wallet details…</p>}
   {history&&data&&!data.history.length&&<p>No withdrawal requests yet.</p>}
   {history&&!!data?.history.length&&<p>Newest first · Philippine time · Updates every 30 seconds</p>}
   {!history&&data?.eligible&&<>
     {methods?<p>Add your GCash or bank account before you reach ₱100. Use your registered name.</p>:<>
       <p className="rounded-xl bg-[#0d2046] p-4 text-white">Available balance <strong className="ml-2 text-xl">₱{data.available.toLocaleString('en-PH')}</strong></p>
       <p>Request a payout anytime with at least ₱100 in available rewards. No cutoff dates or personal purchases required. Admin reviews each request before payment.</p>
     </>}
     {!methods&&!enough&&!open&&<p className="rounded-xl bg-amber-50 p-3">₱{100-data.available} more in rewards to reach the minimum.</p>}
     {open?<p>A withdrawal is in progress. <a className="underline" href="#my-payouts">View My Payouts →</a></p>:!data.verified?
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
   {((mode==='withdraw'&&!open)||mode==='history')&&<a href="#my-payouts" className="block font-semibold underline">View My Payouts →</a>}
   {(history||mode==='embedded')&&data?.history.map(r=><PayoutCard key={r.id} row={r}/>)}
   {payouts&&data&&(data.hasMore||page>1)&&<nav aria-label="Payout pages" className="flex items-center justify-between">
     <button className={button} disabled={page===1} onClick={()=>{set(undefined);go(page-1)}}>Newer</button>
     Page {page}
     <button className={button} disabled={!data.hasMore} onClick={()=>{set(undefined);go(page+1)}}>Older</button>
   </nav>}
 </section>
}

const statuses={
 pending:['Pending','bg-amber-100 text-amber-950','Waiting for Admin approval.'],
 processing:['Processing','bg-blue-100 text-blue-900','Admin is processing your payout.'],
 paid:['Paid','bg-emerald-100 text-emerald-900',''],
 rejected:['Rejected','bg-rose-100 text-rose-900','']
} as const
type Payout={id:string;state:keyof typeof statuses;amount:number;requested_at:string;claimed_at:string|null;resolved_at:string|null;note:string|null}
const date=new Intl.DateTimeFormat('en-PH',{timeZone:'Asia/Manila',dateStyle:'medium',timeStyle:'short'})
function PayoutCard({row:r}:{row:Payout}){
 const [label,color,hint]=statuses[r.state]
 const paid=r.state==='paid'
 return <article className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
   <div className="flex items-center justify-between gap-2">
     <strong className="text-xl tabular-nums">₱{Number(r.amount).toLocaleString('en-PH',{minimumFractionDigits:2})}</strong>
     <span className={'rounded-full px-3 py-1 text-xs font-bold '+color}>{label}</span>
   </div>
   {hint&&<p className="mt-2 font-medium">{hint}</p>}
   <dl className="mt-3 space-y-2 text-sm">
     {[['Requested',r.requested_at],['Processing started',r.claimed_at],[paid?'Marked paid':'Rejected',r.resolved_at]].map(([title,stamp])=>stamp&&
       <div key={title} className="flex flex-wrap justify-between gap-x-3"><dt className="text-slate-600">{title}</dt><dd><time dateTime={stamp}>{date.format(new Date(stamp))} PHT</time></dd></div>)}
     {r.note&&(paid||r.state==='rejected')&&<div className="border-t border-slate-200 pt-2">
       <dt className="text-xs text-slate-600">{paid?'Payment reference':'Reason for rejection'}</dt>
       <dd className="break-all font-semibold">{r.note}</dd>
     </div>}
   </dl>
 </article>
}
