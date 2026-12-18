'use client'
import {useEffect,useState} from 'react'

export default function ResellerSettings(){
 const [value,setValue]=useState('')
 const [saved,setSaved]=useState<number>()
 const [busy,setBusy]=useState(true)
 const [message,setMessage]=useState('')
 async function request(step:'read'|'save',minimum?:number,previous?:number){
  setBusy(true)
  setMessage('')
  try{
   const response=await fetch('/api/admin/reseller-settings',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({step,minimum,previous})})
   const data=await response.json()
   if(!response.ok){setMessage(data.error||'Admin access required.');return}
   setSaved(data.minimum)
   setValue(String(data.minimum))
   if(step==='save')setMessage('Saved. Scan again to refresh any open checkout.')
  }catch{setMessage('Unable to confirm the setting. Reload to check the current minimum.')}
  finally{setBusy(false)}
 }
 useEffect(()=>{void request('read')},[])
 return <main className="mx-auto max-w-xl p-5 text-[#0D1B3E]">
  <form className="overflow-hidden rounded-2xl bg-white shadow-sm" onSubmit={e=>{e.preventDefault();void request('save',Number(value),saved)}}>
   <header className="bg-[#0D1B3E] p-6 text-white">
    <p className="text-xs font-bold uppercase tracking-widest text-amber-300">Reseller settings</p>
    <h1 className="mt-2 text-2xl font-bold">Wholesale pricing</h1>
    <p className="mt-2">₱199 per bottle · Branch &amp; City Distributor</p>
   </header>
   <div className="space-y-4 p-6">
    <label className="block font-semibold">Minimum bottles for ₱199 pricing
     <input type="number" min="1" max="10" required disabled={busy||!saved} value={value} onChange={e=>{setValue(e.target.value);setMessage('')}} className="mt-2 block w-full rounded-xl border p-3 text-xl"/>
    </label>
    <p className="text-sm">Choose 1–10 bottles. Smaller reseller orders cost ₱219 per bottle. Loyalty members still unlock ₱219 pricing after five verified bottles.</p>
    <button disabled={busy||!saved||Number(value)===saved} className="w-full rounded-xl bg-[#0D1B3E] p-3 font-semibold text-white disabled:opacity-50">{busy?'Please wait…':'Save minimum'}</button>
    <p role="status">{message}</p>
   </div>
  </form>
 </main>
}
