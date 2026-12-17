'use client'
import {useEffect,useState} from 'react'
const smsLabels:Record<string,string>={
 accepted:'Accepted by SMS provider',unconfirmed:'Acceptance unconfirmed',started:'Attempt started · acceptance unknown',
 disabled:'SMS disabled or unconfigured',invalid_mobile:'Skipped · invalid mobile number'
}
type Row={ticket:string;method:string;payment_ref:string;units:number;price:number;submitted_at:string;name:string;outlet:string;buyer:string}
async function request(data:object){
 const res=await fetch('/api/admin/loyalty-review',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
 if(!res.ok)throw Error((await res.json()).error)
 return res.json()
}
export default function Review(){
 const [rows,setRows]=useState<Row[]>([])
 const [posted,setPosted]=useState<{sms_enabled:boolean;sms_status:string|null;payment_ref:string;units:number;affiliate:number;sponsor_override:number;nationwide_pool:number;load_debit:number;settled_at:string;outlet:string;buyer:string;sponsor:string}[]>([])
 const [busy,setBusy]=useState(true)
 const [message,setMessage]=useState('')
 async function refresh(){
  try{setRows(await request({step:'list'}));setPosted(await request({step:'recent'}))}
  catch{setMessage('Unable to load receipts. Try again.')}
  finally{setBusy(false)}
 }
 useEffect(()=>{void refresh()},[])
 async function decide(ticket:string,data?:FormData){
  if(!data&&!confirm('Reject this receipt and release held stock and load?'))return
  setBusy(true)
  try{
   await request(data?{ticket,step:'approve',verified:true,retailChecked:data.has('retailChecked'),amount:Number(data.get('amount')),reference:String(data.get('ref')).trim().toUpperCase()}:{ticket,step:'reject'})
   setMessage(data?'Sale verified and rewards posted.':'Receipt rejected.')
   await refresh()
  }catch(e){setMessage(e instanceof Error?e.message:'Refresh to check status.')}
  finally{setBusy(false)}
 }
 return <section className="mx-auto max-w-3xl space-y-4 p-5 text-slate-900">
 <h1 className="text-2xl font-bold">Loyalty sales review</h1>
 <p>Check the register or receiving GCash account and verify handover. Approval deducts stock and posts rewards. Reject only after resolving the payment and recovering any bottles.</p>
 <button disabled={busy} onClick={()=>void refresh()} className="underline">Refresh receipts</button>
 <p role="status">{message||(!busy&&!rows.length?'No pending receipts.':'')}</p>
 {rows.map(r=><form key={r.ticket} className="space-y-3 rounded-xl bg-white p-5 shadow" onSubmit={e=>{e.preventDefault();void decide(r.ticket,new FormData(e.currentTarget))}}>
 <strong>{r.outlet} → @{r.buyer} · {r.units} × {r.name} · ₱{r.units*r.price}</strong>
 <p>{new Date(r.submitted_at).toLocaleString()} · {r.method} · {r.payment_ref}</p>
 <input required name="ref" className="rounded border p-2" placeholder="Payment reference"/>
 <input required name="amount" type="number" min="1" className="rounded border p-2" placeholder="Amount received"/>
 {r.price===199&&<label className="block"><input required type="checkbox" name="retailChecked"/> I verified the approved reseller’s retail sales evidence for this purchase.</label>}
 <label className="block"><input required type="checkbox"/> I verified payment and handover.</label>
 <button disabled={busy} className="rounded-lg bg-blue-950 px-4 py-2 text-white">Approve sale</button>
 <button type="button" disabled={busy} className="ml-4 text-red-700" onClick={()=>void decide(r.ticket)}>Reject</button>
 </form>)}
 <h2 className="text-lg font-bold">Latest verified loyalty sales</h2>
 {posted.length>0&&<p className="text-sm">Reward SMS · {posted[0].sms_enabled?'Configured':'Disabled or missing provider key'}</p>}
 {posted.map(r=><article key={r.payment_ref} className="break-words rounded-xl bg-white p-4 shadow-sm">
   <strong>{r.payment_ref} · {r.outlet} → @{r.buyer} · {r.units} bottles</strong>
   <p>{new Date(r.settled_at).toLocaleString('en-PH',{timeZone:'Asia/Manila'})}</p>
   <p>Sponsor @{r.sponsor} · Affiliate ₱{r.affiliate} · Override ₱{r.sponsor_override}</p>
   <p>Pool ₱{r.nationwide_pool} · City load deducted ₱{r.load_debit}</p>
   <p className="text-sm text-slate-600">Reward SMS · {r.sms_status?smsLabels[r.sms_status]:'No attempt recorded'}</p>
 </article>)}
 </section>
}
