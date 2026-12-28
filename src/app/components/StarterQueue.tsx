'use client'
import {useEffect,useState} from 'react'
import type {PosQuote,Starter} from '@/app/lib/v3Pos'

const endpoint='/api/starter-pickup'
type Stage='pending'|'preparing'|'ready'|'completed'|'cancelled'
type Order={id:string;state:Stage;created_at:string;username:string;full_name:string;member_id:string;mix:Record<string,number>}
type Stock={id:string;name:string;available:number}
type Queue={mode:'hq'|'admin'|'member';rows:Order[];stock:Stock[]}
const labels:Record<Stage,string>={pending:'Awaiting acceptance',preparing:'Preparing',ready:'Ready for pickup',cancelled:'Cancelled',completed:'Collected'}
const style='rounded-xl bg-[#102449] px-4 py-3 text-sm font-bold text-white disabled:opacity-40'
const card='rounded-2xl border border-slate-200 bg-white p-5 shadow-sm'
const changed='starter-updated'
async function request(body?:object){
 const res=await fetch(endpoint,{cache:'no-store',...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})})
 const data=await res.json().catch(()=>null)
 if(!res.ok||!data)throw Error(data?.error||'Unable to load requests. Refresh and check the latest status.')
 return data
}
export function useStarterCount(enabled:boolean){
 const [count,set]=useState(0)
 useEffect(()=>{
   if(!enabled)return
   let sequence=0
   async function refresh(){
     if(document.hidden)return
     const id=++sequence
     try{
       const res=await fetch(endpoint+'?count=1',{cache:'no-store'})
       if(!res.ok)return
       const {n}=await res.json()
       if(id===sequence)set(n)
     }catch{/* retry on the next refresh */}
   }
   void refresh()
   const timer=setInterval(refresh,30000)
   window.addEventListener(changed,refresh)
   window.addEventListener('focus',refresh)
   return ()=>{sequence++;clearInterval(timer);window.removeEventListener(changed,refresh);window.removeEventListener('focus',refresh)}
 },[enabled])
 return enabled?count:0
}
function Mix({stock,submit,busy}:{stock:Stock[];submit:(items:Record<string,number>)=>void;busy:boolean}){
 const [items,set]=useState<Record<string,number>>({})
 const total=Object.values(items).reduce((a,b)=>a+b,0)
 const available=stock.filter(p=>p.available>0)
 const valid=Object.entries(items).every(([id,n])=>available.some(p=>p.id===id&&p.available>=n))
 return <div className="space-y-3">
   <div className="flex justify-between font-bold"><span>Choose the scent mix</span><span>{total} / 10</span></div>
   <div className="grid max-h-72 gap-2 overflow-y-auto sm:grid-cols-2">
     {available.map(p=><label key={p.id} className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 p-3">
       <span>{p.name}<small className="block text-slate-600">{p.available} available</small></span>
       <select className="rounded-lg border bg-white p-2" value={items[p.id]||0} onChange={e=>{
         const next={...items,[p.id]:Number(e.target.value)}
         if(!next[p.id])delete next[p.id]
         set(next)
       }}>{Array.from({length:1+Math.min(p.available,10-total+(items[p.id]||0))},(_,i)=><option key={i}>{i}</option>)}</select>
     </label>)}
   </div>
   {available.reduce((a,p)=>a+p.available,0)<10&&<p className="text-amber-900">Not enough stock. Receive stock before marking this package ready.</p>}
   {!valid&&<button onClick={()=>set({})}>Stock changed · Reset selection</button>}
   <button className={style} disabled={!valid||total!==10||busy} onClick={()=>submit(items)}>Reserve 10 bottles & mark ready</button>
 </div>
}
export function StarterQueue({member=false}:{member?:boolean}){
 const [data,set]=useState<Queue>()
 const [error,fail]=useState('')
 const [busy,wait]=useState(false)
 const [tick,reload]=useState(0)
 useEffect(()=>{
   if(busy)return
   let active=true
   async function load(){
     if(document.hidden)return
     try{const d=await request();if(active)set(d)}
     catch(e){if(active)fail((e as Error).message)}
   }
   void load()
   const timer=setInterval(load,30000)
   window.addEventListener('focus',load)
   return ()=>{active=false;clearInterval(timer);window.removeEventListener('focus',load)}
 },[busy,tick])
 async function act(action:string,id?:string,mix?:Record<string,number>){
   if(busy)return
   if(action==='request'&&!confirm('Request 10 perfumes and one free tester? Pay ₱1,990 cash at Sogod HQ when you collect.'))return
   if(action==='cancel'&&!confirm('Cancel this upgrade request and release any reserved stock?'))return
   wait(true);fail('')
   try{
     await request({action,id,mix})
     window.dispatchEvent(new Event(changed))
     set(undefined)
   }catch(e){fail((e as Error).message)}
   finally{wait(false)}
 }
 const hq=data?.mode==='hq'
 return <div className="mx-auto max-w-4xl space-y-4 text-sm text-[#102449]">
   <section className="rounded-3xl bg-gradient-to-br from-[#091633] to-[#18416a] p-6 text-white">
     <p className="text-xs font-bold uppercase tracking-widest text-amber-300">Hiroma · Sogod HQ</p>
     <h2 className="mt-2 text-2xl font-bold">{member?'Reseller starter package':'Reseller upgrades'}</h2>
     <p className="mt-4 text-lg">10 perfumes × ₱199 <strong className="text-amber-200">+ 1 free tester</strong></p>
     <p className="mt-1 text-3xl font-bold">₱1,990</p>
     <p className="mt-3">Cash on pickup only. Sogod HQ selects the scents. Bring your Digital ID.</p>
     {member&&<p className="mt-2 text-slate-200">No previous purchase required. Your reseller account activates after payment and pickup.</p>}
     {member&&data&&(!data.rows.length||data.rows[0].state==='cancelled')&&<button className="mt-5 rounded-xl bg-amber-300 px-5 py-3 font-bold text-[#102449]" disabled={busy} onClick={()=>act('request')}>Request upgrade →</button>}
   </section>
   <div className="flex justify-between"><strong>{member?'Your request':'Open requests · '+(data?.rows.length??'…')}</strong><button disabled={busy} className="underline" onClick={()=>{fail('');reload(n=>n+1)}}>Refresh</button></div>
   {error&&<p role="alert" className="rounded-xl bg-red-50 p-3 text-red-800">{error}</p>}
   {data&&!data.rows.length&&<p className={card}>{member?'No request yet. You can request the package above.':'No open requests.'}</p>}
   {data?.rows.map(r=><article className={card+' space-y-4'} key={r.id}>
     <div className="flex flex-wrap items-center justify-between gap-3">
       <div><strong className="text-lg">{r.full_name}</strong><p>@{r.username} · {r.member_id}</p></div>
       <strong className={'rounded-full px-3 py-2 '+(r.state==='ready'?'bg-emerald-100 text-emerald-900':'bg-amber-100 text-amber-900')}>{labels[r.state]}</strong>
     </div>
     <p className="text-xs text-slate-600">Requested {new Date(r.created_at).toLocaleString('en-PH',{timeZone:'Asia/Manila'})} PHT</p>
     {hq&&r.state==='pending'&&<button className={style} disabled={busy} onClick={()=>act('accept',r.id)}>Accept & prepare</button>}
     {hq&&r.state==='preparing'&&<Mix stock={data.stock} busy={busy} submit={items=>act('ready',r.id,items)}/>}
     {r.state==='ready'&&(hq?<><p>{Object.entries(r.mix).map(([id,n])=>n+' × '+(data.stock.find(p=>p.id===id)?.name??id)).join(' · ')} + 1 free tester</p>
       <a href="/dashboard/city/orders?action=walk-in" className="block font-bold underline">Open walk-in checkout → Scan Digital ID</a></>:member?<a className="font-bold underline" href="#id">Show Digital ID for pickup →</a>:<p>Awaiting Digital ID scan and cash payment at Sogod HQ.</p>)}
     {member&&r.state==='completed'&&<a href="/dashboard/reseller" className="font-bold underline">Open reseller dashboard →</a>}
     {(hq||member&&r.state==='pending')&&r.state!=='completed'&&r.state!=='cancelled'&&<button disabled={busy} className="text-rose-800 underline" onClick={()=>act('cancel',r.id)}>Cancel request</button>}
   </article>)}
 </div>
}

export function Pickup({quote,starter,regular,done}:{quote:PosQuote;starter:Starter;regular:()=>void;done:(sold:boolean)=>void}){
 const [amount,cash]=useState('')
 const [tester,check]=useState(false)
 const [hand,confirmHand]=useState(false)
 const [busy,wait]=useState(false)
 const [error,fail]=useState('')
 const [receipt,record]=useState('')
 const valid=/^\d{1,9}(\.\d{1,2})?$/.test(amount)&&Number(amount)>=1990&&tester&&hand
 async function finish(){
   if(!valid||busy||!confirm("Record ₱1,990 cash and activate @"+quote.username+" as a reseller?"))return
   wait(true);fail('')
   try{
     const result=await request({action:'complete',id:starter.id,proof:quote.proof,cash:Number(amount),tester,handover:hand})
     record(result.receipt)
     window.dispatchEvent(new Event(changed))
   }catch(e){fail((e as Error).message)}
   finally{wait(false)}
 }
 return <dialog ref={el=>{if(el&&!el.open)el.showModal()}} onCancel={e=>{e.preventDefault();if(!busy)done(!!receipt)}}
   className="m-auto max-h-[94dvh] w-[95vw] max-w-lg overflow-auto rounded-3xl text-[#102449] backdrop:bg-slate-950/60">
   <header className="bg-[#0d2046] p-5 text-white"><p className="text-xs font-bold uppercase tracking-widest text-amber-300">Sogod HQ · Reseller upgrade</p>
     <h2 className="mt-1 text-xl font-bold">@{quote.username}</h2>{quote.member_id}</header>
   <div className="space-y-4 p-5 text-sm">
     {receipt?<p role="status" className="break-all rounded-xl bg-emerald-50 p-4">Payment recorded · Reseller activated · ₱1,990<br/>{receipt}</p>:<>
       <strong className="text-lg">{labels[starter.state as Stage]}</strong>
       <p>10 perfumes + 1 free tester · ₱1,990 cash</p>
       {starter.state!=='ready'?<p>Do not collect payment yet. Finish preparation in Reseller Upgrades, then scan again.</p>:!starter.scanned?<p>Scan the Digital ID QR to release this package.</p>:<>
         <p>{starter.mix.map(p=>p.units+' × '+p.name).join(' · ')}</p>
         <label className="block">Cash received (₱)<input className="mt-1 w-full rounded-xl border p-3" inputMode="decimal" value={amount} onChange={e=>cash(e.target.value)}/></label>
         <p>Change · ₱{Math.max(0,Number(amount)-1990).toFixed(2)}</p>
         <label className="block"><input type="checkbox" checked={tester} onChange={e=>check(e.target.checked)}/> One free tester included, separate from sellable stock.</label>
         <label className="block"><input type="checkbox" checked={hand} onChange={e=>confirmHand(e.target.checked)}/> I matched the Digital ID, received cash and handed over all ten perfumes.</label>
         <button className={style+' w-full'} disabled={!valid||busy} onClick={finish}>Complete pickup & activate reseller</button>
       </>}
       {error&&<p role="alert" className="text-red-800">{error}</p>}
       <button disabled={busy} onClick={regular} className="underline">Regular purchase instead</button>
     </>}
     <button className="block w-full rounded-xl border p-3 font-bold" disabled={busy} onClick={()=>done(!!receipt)}>{receipt?'Done':'Close'}</button>
   </div>
 </dialog>
}
