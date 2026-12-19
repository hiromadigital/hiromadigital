'use client'
import HQStock from './HQStock'
import {useState,useEffect,useCallback} from 'react'
type Job={pickup:string|null;id:string;code:string;kind:string;status:string;payment:string;method:string;ref:string;total:number;created_at:string;notes:string;username:string;full_name:string;prepared_at:string;ready_at:string;released_at:string;received_at:string;processor:string;items:{name:string;qty:number;price:number}[]}
type Close={id:string;day:string;state:string;opening:number;cash:number;counted:number;expenses:number;electronic:number;deposit:number;bank_ref:string;notes:string;has_proof:boolean;review_note:string;author:string;reviewer:string}
type Data={mode:'admin'|'hq'|'city'|'dealer';jobs:Job[];day:string;money:{cash:number;gcash:number;bank:number;other:number;opening:number|null};sales:{stamp:string;method:string;receipt:string;amount:number;channel:string}[];closes:Close[];inventory:{product_id:string;quantity:number;reserved_quantity:number;product:{name:string}}[];locations:{username:string;qty:number;reserved:number;dist_level:string;role:string}[];transfers:{code:string;status:string;username:string;dispatched_at:string}[];branches:{id:string;username:string}[];products:{id:string;stock:number;name:string}[];price:number}
const peso=(n:number)=>Number(n).toLocaleString('en-PH',{style:'currency',currency:'PHP'})
const time=(s:string)=>new Date(s).toLocaleString('en-PH',{timeZone:'Asia/Manila',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})
const card='rounded-2xl border border-slate-200 bg-white p-5 shadow-sm'
const btn='rounded-xl bg-[#102449] px-4 py-3 text-sm font-semibold text-white disabled:opacity-40'
const minor='rounded-xl border border-slate-300 px-4 py-3 text-sm font-semibold disabled:opacity-40'
const input='mt-1 block w-full rounded-xl border border-slate-300 bg-white p-3 text-base'
type Mutate=(action:string,body?:Record<string,unknown>)=>Promise<boolean>
export default function Headquarters(){
 const [adding,add]=useState(false)
 const [day,date]=useState(''),[tab,select]=useState('Orders'),[data,set]=useState<Data>()
 const [busy,wait]=useState(false),[error,fail]=useState(''),[message,say]=useState('')
 useEffect(()=>{if(location.hash==='#liquidation')select('Liquidation')},[])
 const [print,receipt]=useState<Job>()
 const load=useCallback(async(signal?:AbortSignal)=>{
   try{
     const r=await fetch('/api/headquarters?day='+day,{cache:'no-store',signal})
     if(!r.ok)throw Error()
     const d=await r.json()
     if(!signal?.aborted){set(d);fail('')}
   }catch{if(!signal?.aborted){set(undefined);fail('Headquarters unavailable. Check access and refresh.')}}
 },[day])
 useEffect(()=>{
   const c=new AbortController()
   void load(c.signal)
   const timer=setInterval(()=>{if(!document.hidden&&!busy)void load(c.signal)},20000)
   return ()=>{c.abort();clearInterval(timer)}
 },[load,busy])
 const act:Mutate=async(action,body={})=>{
   if(busy)return false
   wait(true);say('')
   try{
     const r=await fetch('/api/headquarters',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,...body})})
     const result=await r.json()
     if(!r.ok)throw Error(result.error||'Unable to process request.')
     if(action==='proof'){if(result.url)window.open(result.url,'_blank','noopener');else throw Error('Proof unavailable.')}
     else say('Saved. Records updated.')
     await load()
     return true
   }catch(e){say((e as Error).message+' Check history before retrying.');return false}
   finally{wait(false)}
 }
 if(!data)return <div className={card}>{error||'Loading Sogod HQ…'} {error&&<button onClick={()=>load()} className={minor}>Retry</button>}</div>
 const hq=data.mode==='hq',admin=data.mode==='admin',monitor=hq||admin
 const m=data.money
 const paid=m?m.cash+m.gcash+m.bank+m.other:0
 const links=monitor?['Orders','Collections','Liquidation','Inventory','Transfers']:['Orders']
 const products=monitor?data.inventory.map(i=>({id:i.product_id,name:i.product.name,stock:i.quantity-i.reserved_quantity})):data.products
 return <div className="mx-auto max-w-6xl space-y-4 text-sm text-[#102449]">
 <header className="rounded-3xl bg-gradient-to-br from-[#07152f] to-[#163966] p-6 text-white">
   <div className="flex flex-wrap items-center justify-between gap-4">
     <div><p className="text-xs font-bold uppercase tracking-[.18em] text-amber-200">Hiroma · {admin?'Admin monitoring':hq?'Headquarters':data.mode==='dealer'?'Dealer pickup':'Distributor receiving'}</p>
     <h1 className="mt-2 text-2xl font-bold">Sogod HQ</h1></div>
     <div className="flex flex-wrap items-center gap-2">{monitor&&<input aria-label="Philippine business date" type="date" className="rounded-lg bg-white p-2 text-slate-900" value={data.day} onChange={e=>{date(e.target.value);set(undefined)}}/>}<button className={minor} onClick={()=>load()}>Refresh</button></div>
   </div>
   {monitor&&<div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4">{[['Collections',paid],['Cash received',m.cash],['GCash',m.gcash],['Bank transfer',m.bank]].map(([label,n])=><div key={label} className="rounded-xl bg-white/10 p-3"><p className="text-xs text-blue-100">{label}</p><strong className="block break-words text-lg">{peso(+n)}</strong></div>)}</div>}
   {monitor&&<p className="mt-3 text-xs text-blue-100">Philippine time · Date applies to collections and cash close. Orders show open orders and orders placed on this date.{m.other>0?' Other collections '+peso(m.other):''}</p>}
 </header>
 {monitor&&<nav className="flex flex-wrap gap-2">{links.map(t=><button key={t} className={t===tab?btn:minor} onClick={()=>{select(t);say('')}}>{t}</button>)}{hq&&<a className={minor} href="/dashboard/city/orders">Resellers & walk-ins →</a>}</nav>}
 {message&&<p role="status" className="sticky top-0 z-10 rounded-xl bg-amber-50 p-4 text-amber-950">{message}</p>}
 <fieldset disabled={busy} className="min-w-0 space-y-4">
 {data.mode==='dealer'&&<StockForm key="dealer" products={products} data={data} act={act}/>}
 {(!monitor||tab==='Orders')&&<>
   <p className="font-semibold">Wholesale orders · {data.jobs.filter(j=>!j.received_at&&j.status!=='cancelled').length} open</p>
   {!data.jobs.length&&<div className={card}>No HQ wholesale orders yet.</div>}
   {data.jobs.map(j=><article key={j.id} className={card+' space-y-3'}>
     <div className="flex flex-wrap justify-between gap-2"><div><strong>{j.code} · {j.kind}</strong><p>{j.full_name} · @{j.username}</p></div>
       <div><strong className="rounded-full bg-blue-50 px-3 py-1 capitalize">{j.received_at?'Received':j.released_at?'Awaiting receipt':j.status.replaceAll('_',' ')}</strong><p className="mt-2">{peso(j.total)} · {j.method} · {j.payment}</p></div>
     </div>
     {j.items.map(i=><p key={i.name}>{i.qty} × {i.name} · {peso(i.price)} each</p>)}
     {j.pickup&&<p>Pickup · {time(j.pickup)} PHT</p>}
     {j.notes&&<p className="break-words">{j.notes}</p>}
     {j.ref&&<p>Payment reference · {j.ref}</p>}
     <div className="flex flex-wrap gap-3 border-t pt-3 text-xs text-slate-600">{[['Ordered',j.created_at],['Preparing',j.prepared_at],['Ready',j.ready_at],['Released',j.released_at],['Received',j.received_at]].map(([label,stamp])=>stamp&&<span key={label}>{label} · {time(stamp)}</span>)}</div>
     {j.processor&&<p>Released by @{j.processor}</p>}
     <div className="flex flex-wrap gap-2">
       {hq&&j.status==='pending'&&<button className={btn} onClick={()=>act('prepare',{id:j.id})}>Start preparing</button>}
       {hq&&j.status==='processing'&&<button className={btn} onClick={()=>act('ready',{id:j.id})}>Ready for pickup</button>}
       {hq&&j.status==='ready_for_pickup'&&<button className={btn} onClick={()=>{
         const reference=j.method==='cash'?'':prompt('Verify funds in the official account and enter the reference.')
         if(reference!==null&&confirm('Confirm '+peso(j.total)+' received by '+j.method+' and products handed over for '+j.code+'?'))void act('release',{id:j.id,reference,confirmed:true})
       }}>Confirm payment & release</button>}
       {((hq&&!j.released_at&&j.status!=='cancelled')||(!monitor&&j.status==='pending'))&&<button className={minor} onClick={()=>{const notes=prompt('Confirm no funds or goods are outstanding. Reason for cancellation?');if(notes)void act('cancel',{id:j.id,notes})}}>Cancel</button>}
       {data.mode==='city'&&j.released_at&&!j.received_at&&<button className={btn} onClick={()=>{if(confirm('Have you received and counted all items?'))void act('receive',{id:j.id})}}>Confirm stock received</button>}
       {j.released_at&&<button className={minor} onClick={()=>{receipt(j);setTimeout(()=>window.print(),150)}}>Print payment receipt</button>}
     </div>
   </article>)}
 </>}
 {tab==='Collections'&&<div className={card}><strong>Payment history · {data.sales.length} receipts</strong>
 {data.sales.map((s,i)=><div key={i} className="mt-3 flex flex-wrap justify-between gap-2 border-t pt-3"><div>{s.channel} · {time(s.stamp)}<p className="break-all text-xs">{s.receipt}</p></div><strong>{s.method} · {peso(s.amount)}</strong></div>)}</div>}
 {monitor&&tab==='Liquidation'&&<>
   {hq&&!data.closes.some(c=>c.state!=='rejected')&&<CashClose key={data.day} data={data} act={act}/>}
   {!data.closes.length&&admin&&<div className={card}>No submitted close for this day.</div>}
   {data.closes.map(c=><article key={c.id} className={card+' space-y-3'}>
     <strong>{c.day} · {c.state} · @{c.author}</strong>
     <p>Opening {peso(c.opening)} · Cash receipts {peso(c.cash)} · Electronic / other {peso(c.electronic)} · Expenses {peso(c.expenses)}</p>
     <p>Expected {peso(c.opening+c.cash-c.expenses)} · Counted {peso(c.counted)} · Variance {peso(c.counted-c.opening-c.cash+c.expenses)}</p>
     <p>Bank deposit {peso(c.deposit)} {c.bank_ref} · Cash retained {peso(c.counted-c.deposit)}</p>
     <p>{c.notes} {c.reviewer&&' · Reviewed by @'+c.reviewer} {c.review_note}</p>
     {c.day===data.day&&c.state==='verified'&&(m.cash!==c.cash||Math.abs(paid-m.cash-c.electronic)>.005)&&<p role="alert" className="text-red-800">Collections changed after verification. Reconcile the difference with Admin.</p>}
     {c.has_proof&&<button className={minor} onClick={()=>act('proof',{id:c.id})}>View deposit slip</button>}
     {admin&&c.state==='submitted'&&<div className="flex gap-3"><button className={btn} onClick={()=>{if(confirm('Confirm cash, expenses, variance and any deposit against company records?'))void act('verify',{id:c.id})}}>Verify close</button>
       <button className={minor} onClick={()=>{const notes=prompt('Reason for recount');if(notes)void act('reject',{id:c.id,notes})}}>Return for recount</button></div>}
   </article>)}
 </>}
 {tab==='Inventory'&&<>
   <button className={btn} onClick={()=>add(true)}>+ Add Stock</button>
   {adding&&<HQStock admin={admin} onSuccess={()=>void load()} onClose={()=>add(false)}/>}
   {admin&&<div className={card}><strong>Stock by location</strong><p className="my-2">Admin and Sogod share one HQ inventory. Other locations hold separate stock.</p>{data.locations.map(l=><p className="mt-2" key={l.username}>@{l.username} · {l.dist_level||l.role} · {l.qty} on hand · {l.reserved} reserved</p>)}</div>}
   <div className={card}><strong>Shared HQ inventory</strong><p className="my-2">{data.inventory.reduce((n,i)=>n+i.quantity,0)} on hand · {data.inventory.reduce((n,i)=>n+i.reserved_quantity,0)} reserved · {products.reduce((n,i)=>n+i.stock,0)} available</p>{data.inventory.map(i=><div key={i.product_id} className="flex flex-wrap justify-between gap-2 border-b py-3"><span>{i.product.name}</span><span>{i.quantity} on hand · {i.reserved_quantity} reserved · <b>{i.quantity-i.reserved_quantity} available</b></span></div>)}</div>
 </>}
 {tab==='Transfers'&&<>
   {hq&&(data.branches.length?<StockForm products={products} data={data} act={act}/>:<p className={card}>No other active branches yet.</p>)}
   <div className={card}>Recent internal transfers · ₱0 sales{data.transfers.map(t=><p key={t.code} className="mt-3">{t.code} · {time(t.dispatched_at)} · @{t.username} · {t.status}</p>)}</div>
 </>}
 </fieldset>
 {print&&<><style>{'@media print{body *{visibility:hidden!important} #hq-receipt,#hq-receipt *{visibility:visible!important} #hq-receipt{position:fixed;inset:0;background:white;padding:20px;color:black;display:block!important}}'}</style>
 <section id="hq-receipt" className="hidden"><h2>HIROMA · Sogod Headquarters</h2><p>Payment receipt {print.code} · {new Date(print.released_at).toLocaleString('en-PH',{timeZone:'Asia/Manila'})} PHT</p>
 <p>{print.full_name} · @{print.username}</p>{print.items.map(i=><p key={i.name}>{i.qty} × {i.name} @ {peso(i.price)} · {peso(i.qty*i.price)}</p>)}<strong>Paid · {peso(print.total)} · {print.method}</strong><p>Processed by @{print.processor}</p></section></>}
 </div>
}
function StockForm({data,products,act}:{data:Data;products:Data['products'];act:Mutate}){
 const dealer=data.mode==='dealer'
 const [pickup,schedule]=useState('')
 const [product,set]=useState(''),[branch,to]=useState(''),[qty,count]=useState(1)
 const stock=products.find(p=>p.id===product)?.stock||0
 return <form className={card+' space-y-3'} onSubmit={async e=>{
   e.preventDefault()
   if(confirm(dealer?'Place cash pickup order at Sogod HQ?':'Dispatch stock to this branch now?')&&await act(dealer?'dealer':'transfer',{id:crypto.randomUUID(),product,branch,qty,pickup})){set('');count(1)}
 }}>
 <strong>{dealer?'Dealer pickup · Cash at Sogod HQ':'Dispatch to a branch · No sales revenue'}</strong>
 {dealer&&<label className="block">Pickup date and time (Philippines)<input className={input} type="datetime-local" required value={pickup} onChange={e=>schedule(e.target.value)}/></label>}
 {!dealer&&<select aria-label="Destination" required className={input} value={branch} onChange={e=>to(e.target.value)}><option value="">Select branch</option>{data.branches.map(b=><option key={b.id} value={b.id}>{b.username}</option>)}</select>}
 <select required aria-label="Product" className={input} value={product} onChange={e=>set(e.target.value)}><option value="">Select product</option>{products.map(p=><option disabled={!p.stock} key={p.id} value={p.id}>{p.name} · {p.stock} available</option>)}</select>
 <label className="block">Quantity<input className={input} required type="number" min={1} max={stock} value={qty} onChange={e=>count(+e.target.value)}/></label>
 <button disabled={!stock||qty>stock} className={btn}>{dealer?'Place order · '+peso(data.price*qty):'Dispatch stock'}</button>
 </form>
}
function CashClose({data,act}:{data:Data;act:Mutate}){
 const m=data.money
 const [opening,start]=useState(String(m.opening??'')),[counted,count]=useState(''),[expenses,spend]=useState('0'),[deposit,bank]=useState('0')
 const [proof,attach]=useState(''),[reference,refNo]=useState(''),[notes,note]=useState('')
 const expected=+opening+m.cash-Number(expenses)
 return <form className={card+' space-y-4'} onSubmit={e=>{
   e.preventDefault()
   if(confirm('Submit the final cash count for '+data.day+'?'))void act('close',{day:data.day,cash:m.cash,opening:+opening,counted:+counted,expenses:+expenses,deposit:+deposit,reference,notes,proof})
 }}>
 <strong>Daily cash reconciliation · {data.day}</strong>
 <p>Count cash before depositing. Include walk-in and wholesale cash. Exclude GCash and bank transfers. Submit once after the last sale.</p>
 <div className="grid gap-3 sm:grid-cols-2">
 {([['Opening cash',opening,start],['Cash expenses',expenses,spend],['Actual count',counted,count],['Bank deposit',deposit,bank]] as const).map(([label,value,change])=><label key={label}>{label}<input type="number" required min="0" step=".01" readOnly={label==='Opening cash'&&m.opening!==null} className={input} value={value} onChange={e=>change(e.target.value)}/></label>)}
 </div>
 <p className="rounded-xl bg-slate-100 p-4">Expected {peso(expected)} · Variance {counted?peso(+counted-expected):'—'} · Retained {counted?peso(+counted-Number(deposit)):'—'}</p>
 {+deposit>0&&<><input required placeholder="Bank and reference number" className={input} value={reference} onChange={e=>refNo(e.target.value)}/>
 <label className="block">Deposit slip (JPG, PNG or WebP, up to 2.7 MB)<input required className={input} type="file" accept="image/jpeg,image/png,image/webp" onChange={e=>{
   const f=e.target.files?.[0];attach('');if(!f)return
   if(f.size>2700000){alert('Choose an image under 2.7 MB.');e.target.value='';return}
   const reader=new FileReader();reader.onload=()=>attach(String(reader.result));reader.readAsDataURL(f)
 }}/></label></>}
 <textarea className={input} placeholder="Expense breakdown and variance explanation" value={notes} maxLength={600} onChange={e=>note(e.target.value)}/>
 <button className={btn} disabled={+deposit>0&&!proof}>Submit for Admin review</button>
 </form>
}
