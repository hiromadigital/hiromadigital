'use client'
import {useEffect,useState} from 'react'
import {useRouter} from 'next/navigation'

type Load={ticket:string;outlet?:string;payment_ref:string;pesos:number;approved:boolean|null}
async function send(admin:boolean,data:object){
 const res=await fetch(admin?'/api/admin/loyalty-wallet':'/api/city/loyalty-wallet',{
  method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)
 })
 if(!res.ok)throw Error((await res.json().catch(()=>null))?.error||'Refresh to check load history.')
 return res.json()
}

export default function PilotLoad({admin=false}:{admin?:boolean}){
 const router=useRouter()
 const [rows,setRows]=useState<Load[]>([])
 const [message,setMessage]=useState('')
 const [busy,setBusy]=useState(true)
 const [revision,setRevision]=useState(0)
 useEffect(()=>{
  let live=true
  send(admin,{step:'list'}).then(data=>{if(live)setRows(data)})
   .catch(()=>{if(live)setMessage('Load history unavailable.')})
   .finally(()=>{if(live)setBusy(false)})
  return ()=>{live=false}
 },[admin,revision])
 function refresh(){setBusy(true);setRevision(n=>n+1);router.refresh()}
 async function submit(form:HTMLFormElement,ticket?:string,reject=false){
  if(reject&&!confirm('Reject this deposit without crediting load?'))return
  const data=new FormData(form)
  setBusy(true)
  try{
   await send(admin,{ticket,approved:!reject,verified:data.has('verified'),reference:data.get('ref'),pesos:Number(data.get('pesos'))})
   form.reset()
   setMessage(admin?(reject?'Deposit rejected.':'City load credited.'):'Submitted for Admin verification.')
   refresh()
  }catch(e){setMessage(e instanceof Error?e.message:'Check history.');setBusy(false)}
 }
 function fields(ticket?:string){
  return <form className="my-3 flex flex-wrap items-center gap-3" onSubmit={e=>{e.preventDefault();void submit(e.currentTarget,ticket)}}>
   <label>Payment reference <input name="ref" className="block rounded border p-2" minLength={6} maxLength={48} required/></label>
   <label>Pesos <input name="pesos" className="block rounded border p-2" type="number" min="1" max="100000" required/></label>
   {admin&&<label><input name="verified" type="checkbox" required/> I independently verified this deposit.</label>}
   <button className="rounded bg-blue-950 p-3 text-white" disabled={busy}>{admin?'Approve deposit':'Request City load'}</button>
   {admin&&<button type="button" disabled={busy} onClick={e=>void submit(e.currentTarget.form!,ticket,true)}>Reject</button>}
  </form>
 }
 return <section className="mx-auto max-w-3xl rounded-xl bg-white p-5 text-slate-900">
  <h2 className="text-lg font-bold">City loyalty deposits</h2>
  <p>Use the unique payment reference for a separate City loyalty deposit. Only verified deposits increase available load.</p>
  {!admin&&fields()}
  <button disabled={busy} className="underline" onClick={refresh}>Refresh deposits</button>
  <p role="status">{message}</p>
  {rows.map(r=><div key={r.ticket} className="mt-3 break-words border-t pt-3">
   <strong>{r.outlet} {r.payment_ref} · ₱{r.pesos}</strong> · {r.approved===null?'Pending':r.approved?'Approved':'Rejected'}
   {admin&&fields(r.ticket)}
  </div>)}
 </section>
}
