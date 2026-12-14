'use client'
import {useState} from 'react'
import type {PreviewOrder} from '@/app/lib/v3Shop'

export default function PaymentEvidence({order}:{order:PreviewOrder}){
  const [pending,setPending]=useState(!!order.proof_at)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  if(order.settled||!['gcash','bank_transfer'].includes(order.payment_method??''))return null
  if(pending)return <p role="status" className="w-full rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Proof submitted · Pending seller verification</p>
  const field='mt-1 block w-full min-w-0 rounded-lg border bg-white p-2'
  return <details className="w-full rounded-xl bg-slate-50 p-4 text-sm">
    <summary className="cursor-pointer font-semibold">Upload payment proof · ₱{order.quantity*order.unit_price}</summary>
    <form className="mt-4 grid gap-4 sm:grid-cols-2" onSubmit={async e=>{
      e.preventDefault()
      const data=new FormData(e.currentTarget)
      data.set('id',order.request_id)
      setBusy(true);setError('')
      try{
        const response=await fetch('/api/v3/preview-orders',{method:'PUT',body:data})
        if(response.ok)setPending(true)
        else setError((await response.json()).error)
      }catch{setError('Unable to confirm upload. Refresh My Purchases before retrying.')}
      finally{setBusy(false)}
    }}>
      <p className="sm:col-span-2">Local simulation only. Use a fictional receipt. Never send money or upload real payment details.</p>
      <label>Reference number<input className={field} required name="reference" maxLength={40}/></label>
      <label>Payment date and time (PHT)<input required className={field} type="datetime-local" name="paid"/></label>
      <label className="sm:col-span-2">Screenshot · PNG, JPEG or WebP up to 5 MB
        <input className={field} type="file" name="image" required accept="image/jpeg,image/png,image/webp"/></label>
      {error&&<p role="alert" className="text-red-800 sm:col-span-2">{error}</p>}
      <button disabled={busy} className="rounded-xl bg-[#10254c] p-3 font-semibold text-white">{busy?'Uploading…':'Submit for verification'}</button>
    </form>
  </details>
}
