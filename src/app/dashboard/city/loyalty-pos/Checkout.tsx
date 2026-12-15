'use client'

import {useEffect,useRef,useState} from 'react'
import type {PosQuote} from '@/app/lib/v3Pos'

const button='rounded-xl bg-[#0d2046] px-5 py-3 font-semibold text-white disabled:opacity-50'
const input='block w-full rounded-xl border border-slate-300 bg-white px-3 py-3'
export default function Checkout({initial:quote,onClose}:{initial:PosQuote;onClose:(sold:boolean)=>void}){
  const settlement=quote.settlement===true
  const dialog=useRef<HTMLDialogElement>(null)
  useEffect(()=>{dialog.current?.showModal()},[])
  const [method,setMethod]=useState('cash')
  const [reference,setReference]=useState('')
  const [amount,setAmount]=useState('')
  const [confirmed,setConfirmed]=useState(false)
  const [product,setProduct]=useState('')
  const minimum=quote.minimum??1
  const [quantity,setQuantity]=useState(minimum)
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const [receipt,setReceipt]=useState('')
  const debit=quote?.balance===undefined?0:(quote.price-199)*quantity
  const reserveShort=quote.reserve!==undefined&&quote.reserve<20*quantity
  const short=quote?.balance!==undefined&&quote.balance<debit
  const available=quote?.stock.find(s=>s.id===product)?.available??0
  async function send(){
    if(busy)return
    setBusy(true);setError('')
    try{
      const response=await fetch('/api/city/loyalty-pos',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({step:'complete',memberId:quote.member_id,proof:quote.proof,
          method,reference:reference.trim().toUpperCase(),amount:Number(amount),price:quote.price,product,quantity,paidAndHandedOver:true})})
      const data=await response.json()
      if(!response.ok){setError(data.error||"Sign in to the distributor portal as the outlet owner.");return}
        setReceipt(settlement?'Receipt '+reference+' submitted for Admin review. No stamps or credits until approved.':'Test receipt '+data.receipt+' · '+data.quantity+' × ₱'+data.price+' · '+Math.min(data.count,5)+'/5 verified')
    }catch{setError('Connection interrupted. Check Sales & load before retrying. Do not collect payment again.')}
    finally{setBusy(false)}
  }
  return <dialog ref={dialog} onCancel={e=>e.preventDefault()} className="m-auto max-h-[94dvh] w-full max-w-2xl rounded-2xl p-4 text-[#0d2046] backdrop:bg-black/50">
    <header className="mb-4 flex items-center justify-between">
      <h2 className="text-xl font-bold">{settlement?'Walk-in order':'Local test order'}</h2>
      <button disabled={busy} className={button} onClick={()=>onClose(!!receipt)}>{receipt?'Done':'Cancel'}</button>
    </header>
    <p className="mb-4">{settlement?'One scent per receipt. Credits post after Admin verifies payment and handover.':'Test only. No real payment.'}</p>
    {settlement&&<a className="block text-sm font-semibold underline" href="/dashboard/city/loyalty-wallet">Check receipts and available load →</a>}
    {receipt&&<p role="status" className="break-words rounded-xl bg-emerald-50 p-4 text-emerald-900">{receipt}</p>}
    <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      {!receipt&&<>
        <p className="text-sm">{quote.outlet}</p>
        {settlement&&<p className="text-sm">Scan valid for 5 minutes. Stock is held only after submission. If interrupted, check Sales &amp; load before retrying. Never charge twice.</p>}
        {quote.balance!==undefined&&<aside className="rounded-xl bg-slate-100 p-4">Available City load ₱{quote.balance} · Deduction ₱{debit}
          {short&&<p role="alert" className="text-red-700">Insufficient load. Request ₱{debit-quote.balance} more in City load wallet or reduce the quantity.</p>}</aside>}
        {reserveShort&&<p role="alert">Insufficient company reserve. Reduce the quantity or contact HQ before collecting payment.</p>}
        <h2 className="text-xl font-bold">@{quote.username} · {quote.member_id}</h2>
        <p>₱{quote.price} per bottle · {Math.min(quote.count,5)}/5 verified · {minimum===5?'Business reseller · minimum 5 bottles':quote.count>=5?'Loyalty member':'Registered member'}</p>
        {quote.stock.length?<label className="block">Scent<select className={input} disabled={busy} value={product} onChange={e=>{setConfirmed(false);setProduct(e.target.value);setQuantity(minimum)}}>
          <option value="">Select a scent</option>{quote.stock.map(s=><option value={s.id} key={s.id}>{s.name} · {s.available} available</option>)}</select></label>:<p>No eligible bottles in stock. Do not take payment.</p>}
        {product&&<label className="block">Bottles<select className={input} disabled={busy} value={quantity} onChange={e=>{setConfirmed(false);setQuantity(Number(e.target.value))}}>
          {Array.from({length:Math.min(available,quote.limit)-minimum+1},(_,i)=><option key={i}>{i+minimum}</option>)}</select></label>}
        {quote.count<5&&<p className="text-sm">Up to {quote.limit} at ₱{quote.price}. Start a new receipt for bottles at the loyalty price.</p>}
        {product&&<p className="text-lg font-semibold">Total · ₱{quote.price*quantity}</p>}
        {settlement&&product&&<fieldset disabled={busy} className="space-y-3">
          <label>Payment method<select className={input} value={method} onChange={e=>{setMethod(e.target.value);setConfirmed(false)}}><option value="cash">Cash</option><option value="gcash">GCash</option></select></label>
          <label>Unique receipt or GCash reference<input className={input} value={reference} onChange={e=>{setReference(e.target.value);setConfirmed(false)}}/></label>
          <label>Amount received (₱)<input className={input} type="number" value={amount} onChange={e=>{setAmount(e.target.value);setConfirmed(false)}}/></label>
          <label className="block"><input disabled={short||reserveShort||busy} type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> Payment received and bottles handed over</label>
        </fieldset>}
        <div className="flex flex-wrap gap-3">
        <button className={button} disabled={!product||busy||short||reserveShort||quantity>available||(settlement&&(!confirmed||Number(amount)!==quote.price*quantity||!/^[a-z0-9_-]{6,100}$/i.test(reference.trim())))} onClick={()=>void send()}>{settlement?'Submit for review':'Confirm test payment & handover'}</button></div>
      </>}
      {error&&<p role="alert" className="text-red-700">{error}</p>}
    </section>
  </dialog>
}
