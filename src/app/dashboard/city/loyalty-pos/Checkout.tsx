'use client'

import {useEffect,useRef,useState} from 'react'
import {Pickup} from '@/app/components/StarterQueue'
import {resellerTerms,type PosQuote} from '@/app/lib/v3Pos'

const button='rounded-xl bg-[#0d2046] px-5 py-3 font-semibold text-white disabled:opacity-50'
const input='block w-full rounded-xl border border-slate-300 bg-white px-3 py-3'
export default function Checkout({initial:quote,onClose}:{initial:PosQuote;onClose:(sold:boolean)=>void}){
  const [regular,setRegular]=useState(false)
  if(quote.starter&&!regular)return <Pickup quote={quote} starter={quote.starter} regular={()=>setRegular(true)} done={onClose}/>
  return <RegularCheckout initial={quote} onClose={onClose}/>
}
function RegularCheckout({initial:quote,onClose}:{initial:PosQuote;onClose:(sold:boolean)=>void}){
  const settlement=quote.settlement===true
  const dialog=useRef<HTMLDialogElement>(null)
  useEffect(()=>{dialog.current?.showModal()},[])
  const [method,setMethod]=useState('cash')
  const [reference,setReference]=useState('')
  const [amount,setAmount]=useState('')
  const [retailChecked,checkRetail]=useState(false)
  const [product,setProduct]=useState('')
  const minimum=1
  const [quantity,setQuantity]=useState(minimum)
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const [receipt,setReceipt]=useState('')
  const price=quote.minimum===undefined?quote.price:resellerTerms(quote.minimum,quantity).price
  const wholesale=price===199
  const debit=quote?.balance===undefined?0:(price-199)*quantity
  const reserveShort=wholesale&&quote.reserve!==undefined&&quote.reserve<20*quantity
  const short=quote?.balance!==undefined&&quote.balance<debit
  const available=quote?.stock.find(s=>s.id===product)?.available??0
  const total=price*quantity
  const cash=method==='cash'
  const received=Number(amount)
  const change=received-total
  const validPayment=/^\d+(?:\.\d{1,2})?$/.test(amount)&&received<=9999999999&&
    (cash?change>=0:change===0&&/^[a-z0-9_-]{6,100}$/i.test(reference.trim()))
  const scent=quote.stock.find(s=>s.id===product)?.name
  const tier=quote.minimum!==undefined?'Business reseller':quote.count>=5?'Loyalty member':'Registered member'
  const money=(n:number)=>n.toLocaleString('en-PH',{style:'currency',currency:'PHP'})
  function clearPayment(){
    setAmount('');setReference('');checkRetail(false);setError('')
  }
  async function send(){
    if(busy)return
    setBusy(true);setError('')
    try{
      const response=await fetch('/api/city/loyalty-pos',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({step:'complete',memberId:quote.member_id,proof:quote.proof,
          outletConfirmed:true,retailChecked,method,reference:cash?undefined:reference.trim().toUpperCase(),amount:Number(amount),price:price,product,quantity,paidAndHandedOver:true})})
      const data=await response.json()
      if(!response.ok){setError(data.error||"Sign in to the distributor portal as the outlet owner.");return}
      if(settlement&&!data.completed){setError('Check Sales & load for receipt status. Do not charge again.');return}
      setReceipt(data.receipt)
    }catch{setError('Connection interrupted. Check Sales & load before retrying. Do not collect payment again.')}
    finally{setBusy(false)}
  }
  return <dialog ref={dialog} aria-labelledby="checkout-title" onCancel={e=>{e.preventDefault();if(!busy)onClose(!!receipt)}}
    className="m-auto max-h-[94dvh] w-[calc(100%-1.5rem)] max-w-xl overflow-y-auto rounded-3xl bg-white p-0 text-[#0d2046] shadow-2xl backdrop:bg-[#060f26]/65">
    <header className="flex items-center justify-between gap-2 bg-[#0d2046] px-5 py-4 text-white sm:px-7">
      <div><p className="text-xs font-bold uppercase tracking-widest text-[#f1d490]">Hiroma · {quote.outlet}</p>
        <h2 id="checkout-title" className="mt-1 text-xl font-bold">{!settlement?'Test checkout':receipt?'Sale completed':'Walk-in checkout'}</h2></div>
      <button disabled={busy} className="rounded-xl border border-white/30 px-4 py-2 text-sm font-semibold" onClick={()=>onClose(!!receipt)}>{receipt?'Done':'Cancel'}</button>
    </header>
    <section className="space-y-4 p-5 sm:px-7">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-4">
        <div><h3 className="break-all text-lg font-bold">@{quote.username}</h3>
          <p className="text-xs text-slate-600">{quote.member_id} · {Math.min(quote.count+(receipt?quantity:0),5)}/5 verified</p></div>
        <div className="text-sm"><strong className="block text-emerald-800">{tier}</strong>₱{price} per bottle</div>
      </div>
      {receipt?<div role="status" className="space-y-3">
        <div className="rounded-2xl bg-emerald-50 p-5 text-emerald-900">
          <p className="font-semibold">{settlement?'✓ Payment recorded':'Test only'} · {quantity} × {scent}</p>
          <strong className="text-3xl">{money(total)}</strong>
          {settlement&&<p>{cash?'Cash':'GCash'} received {money(received)} · Change {money(change)}</p>}
        </div>
        <p className="break-all text-sm">Receipt · {receipt}</p>
      </div>:<>
        {!settlement&&<p>Test only. No real payment.</p>}
        {quote.stock.length?<div className="grid grid-cols-[minmax(0,1fr)_5.5rem] gap-3">
          <label className="text-sm font-semibold">Scent
            <select className={input} disabled={busy} value={product} onChange={e=>{clearPayment();setProduct(e.target.value);setQuantity(minimum)}}>
              <option value="">Select a scent</option>{quote.stock.map(s=><option value={s.id} key={s.id}>{s.name} · {s.available} left</option>)}
            </select>
          </label>
          <label className="text-sm font-semibold">Bottles
            <select className={input} disabled={busy||!product} value={quantity} onChange={e=>{clearPayment();setQuantity(Number(e.target.value))}}>
              {Array.from({length:product?Math.min(available,quote.limit)-minimum+1:1},(_,i)=><option key={i}>{i+minimum}</option>)}
            </select>
          </label>
        </div>:<p>No eligible bottles in stock. Do not take payment.</p>}
        {quote.minimum!==undefined?<p className="text-xs">₱199 each from {quote.minimum} bottles{quote.minimum>1?' · ₱219 each below that quantity':''}.</p>:quote.count<5&&<p className="text-xs text-slate-600">Up to {quote.limit} at ₱249. Start a new sale for bottle 6 at ₱219.</p>}
        {product&&<>
          {!wholesale&&quote.balance!==undefined&&<p className="text-sm">City load ₱{quote.balance} · Deduction ₱{debit}</p>}
          {(short||reserveShort)&&<p role="alert" className="text-red-700">{short?'Insufficient City load.':'Insufficient company reserve.'} Do not collect payment.</p>}
          {settlement&&<fieldset disabled={busy||short||reserveShort} className="min-w-0 space-y-3">
            <legend className="mb-2 text-sm font-semibold">Payment method</legend>
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
              {['cash','gcash'].map(m=><button key={m} aria-pressed={m===method} className={'rounded-lg py-2 font-semibold '+(m===method?'bg-[#173867] text-white shadow-sm':'text-slate-600')} onClick={()=>{if(m!==method){clearPayment();setMethod(m)}}}>{m==='cash'?'Cash':'GCash'}</button>)}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {!cash&&<label className="text-sm font-semibold">GCash reference<input className={input} maxLength={100} placeholder="6–100 characters" value={reference} onChange={e=>setReference(e.target.value)}/></label>}
              <label className="text-sm font-semibold">Amount received (₱)<input className={input} type="number" step="0.01" min={total} inputMode="decimal" placeholder={total.toFixed(2)} value={amount} onChange={e=>setAmount(e.target.value)}/></label>
              {cash&&<button className="self-end rounded-xl border border-slate-300 py-3 text-sm font-semibold" onClick={()=>setAmount(String(total))}>Exact cash · ₱{total}</button>}
            </div>
            {!cash&&amount&&change!==0&&<p className="text-sm text-red-700">GCash must match the total due.</p>}
            {wholesale&&<label className="block text-sm"><input type="checkbox" checked={retailChecked} onChange={e=>checkRetail(e.target.checked)}/> I verified the reseller’s retail sales evidence.</label>}
          </fieldset>}
          <div className="flex justify-between gap-2 rounded-2xl bg-slate-100 px-4 py-3 text-sm">
            <div>Total due<strong className="block text-2xl">{money(total)}</strong></div>
            {settlement&&cash&&<div className="text-right">{amount&&change<0?'Still due':'Change'}<strong className="block text-xl">{amount?money(Math.abs(change)):'—'}</strong></div>}
          </div>
          {settlement&&<p className="text-xs text-slate-600">Confirm only after receiving payment and handing over the bottles. Stock and rewards update immediately.</p>}
          <button className={button+' w-full'} disabled={busy||short||reserveShort||quantity>available||(settlement&&(!validPayment||(wholesale&&!retailChecked)))} onClick={()=>void send()}>
            {busy?'Processing…':settlement?'Confirm sale · '+money(total):'Confirm test payment & handover'}
          </button>
        </>}
      </>}
      {error&&<p role="alert" className="text-red-700">{error}</p>}
      {settlement&&<a className="block text-center text-sm font-semibold underline" href="/dashboard/city/loyalty-wallet">Sales &amp; load →</a>}
    </section>
  </dialog>
}
