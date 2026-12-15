'use client'
import {useState,useSyncExternalStore} from 'react'
import {useRouter} from 'next/navigation'

const subscribe=()=>()=>{}
export default function LoadForm({id}:{id?:string}){
  const router=useRouter()
  const [message,set]=useState('')
  const ready=useSyncExternalStore(subscribe,()=>true,()=>false)
  const busy=message==='Reviewed'||!ready||message==='Saving…'
  return <form method="post" className="flex flex-wrap items-end gap-3 text-sm" onSubmit={async e=>{
    e.preventDefault()
    if(busy)return
    const form=e.currentTarget
    const fields=new FormData(form)
    const approved=(e.nativeEvent as SubmitEvent).submitter?.getAttribute('value')==='approve'
    const verified=fields.has('verified')
    if(id&&approved&&!verified){set('Confirm the test payment first.');return}
    set('Saving…')
    try{
      const res=await fetch('/api/'+(id?'admin':'city')+'/loyalty-wallet',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify(id?{id,approved,verified}:{pesos:Number(fields.get('amount')),reference:fields.get('reference')})})
      if(!res.ok){set((await res.json()).error);return}
      form.reset();set(id?'Reviewed':'Request submitted');router.refresh()
    }catch{set('Refresh history to check the result.')}
  }}>
    {id?<><label><input type="checkbox" name="verified"/> I verified the amount and reference</label>
      <button className="rounded-lg border border-red-200 px-4 py-3 text-red-700" disabled={busy} value="reject" type="submit">Reject</button></>:<>
      <label className="min-w-0 flex-1 basis-48 font-medium">Amount in pesos<input className="mt-1 w-full rounded-lg border p-3" disabled={!ready} required type="number" min="1" max="100000" name="amount" aria-label="Load in pesos" placeholder="Amount (₱)"/></label>
      <label className="min-w-0 flex-1 basis-48 font-medium">Test reference · 6–48 letters, digits or hyphens<input className="mt-1 w-full rounded-lg border p-3" disabled={!ready} required name="reference" pattern="[a-zA-Z0-9\-]{6,48}" aria-label="Test payment reference" placeholder="Test payment reference"/></label></>}
    <button className="rounded-lg bg-[#0d2046] px-4 py-3 text-white" value="approve" disabled={busy}>{id?'Approve':'Request load'}</button>
    <span className="basis-full" role="status">{message}</span>
  </form>
}
