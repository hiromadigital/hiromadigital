'use client'

import {useEffect,useState} from 'react'
import type {PosQuote} from '@/app/lib/v3Pos'

const button='rounded-xl bg-[#0d2046] px-5 py-3 font-semibold text-white disabled:opacity-50'
const input='block w-full rounded-xl border border-slate-300 bg-white px-3 py-3'
function Camera({done}:{done:(code:string)=>void}){
  const [error,setError]=useState(false)
  useEffect(()=>{
    let stopped=false
    let camera:import('html5-qrcode').Html5Qrcode|undefined
    async function start(){
      const {Html5Qrcode}=await import('html5-qrcode')
      if(stopped)return
      camera=new Html5Qrcode('loyalty-camera')
      await camera.start({facingMode:'environment'},{fps:8},text=>{
        if(!stopped){stopped=true;done(text)}
      },()=>{})
      if(stopped&&camera.isScanning)await camera.stop()
    }
    start().catch(()=>{if(!stopped)setError(true)})
    return ()=>{stopped=true;if(camera?.isScanning)void camera.stop().catch(()=>{})}
  },[done])
  return <div><div id="loyalty-camera" className="mx-auto max-w-sm"/>{error&&<p>Camera unavailable. Enter the username or member ID.</p>}</div>
}

export default function Checkout({settlement=false}:{settlement?:boolean}){
  const [method,setMethod]=useState('cash')
  const [reference,setReference]=useState('')
  const [amount,setAmount]=useState('')
  const [confirmed,setConfirmed]=useState(false)
  const [lookup,setLookup]=useState('')
  const [camera,setCamera]=useState(false)
  const [quote,setQuote]=useState<PosQuote>()
  const [product,setProduct]=useState('')
  const [quantity,setQuantity]=useState(1)
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const [receipt,setReceipt]=useState('')
  const debit=quote?.balance===undefined?0:(quote.price-199)*quantity
  const short=quote?.balance!==undefined&&quote.balance<debit
  const available=quote?.stock.find(s=>s.id===product)?.available??0
  async function send(complete=false){
    if(busy)return
    setBusy(true);setError('')
    try{
      const response=await fetch('/api/city/loyalty-pos',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify(complete&&quote?{step:'complete',memberId:quote.member_id,proof:quote.proof,
          method,reference:reference.trim().toUpperCase(),amount:Number(amount),price:quote.price,product,quantity,paidAndHandedOver:true}:{step:'lookup',lookup})})
      const data=await response.json()
      if(!response.ok){setError(data.error||"Sign in to the distributor portal as the outlet owner.");return}
      if(complete){
        setReceipt(settlement?'Receipt '+reference+' submitted for Admin review. No stamps or credits until approved.':'Test receipt '+data.receipt+' · '+data.quantity+' × ₱'+data.price+' · '+Math.min(data.count,5)+'/5 verified')
        setQuote(undefined);setLookup('')
      }else{setReceipt('');setQuote(data);setConfirmed(false);setReference('');setAmount('');setProduct('');setQuantity(1)}
    }catch{setError('Connection interrupted. Check Sales & load before retrying. Do not collect payment again.')}
    finally{setBusy(false)}
  }
  return <main className="mx-auto max-w-2xl space-y-5 p-4 text-[#0d2046]">
    <header><p className="text-xs font-bold uppercase tracking-widest text-amber-800">{process.env.NODE_ENV==='production'?'Verified member sales':'Local testing only'}</p>
      <h1 className="text-2xl font-bold">Loyalty checkout</h1>
      <p className="text-sm text-slate-600">{settlement?'One scent per receipt. Admin confirms payment and handover before credits post. Do not ring up the same sale in the regular POS.':'Simulated cash purchases only. No real payment, wallet deduction or payout.'}</p></header>
    {settlement&&<a className="block text-sm font-semibold underline" href="/dashboard/city/loyalty-wallet">Check receipts and available load →</a>}
    {receipt&&<p role="status" className="break-words rounded-xl bg-emerald-50 p-4 text-emerald-900">{receipt}</p>}
    <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      {!quote?<form className="space-y-4" onSubmit={e=>{e.preventDefault();void send()}}>
        <label className="block">Username or Digital ID<input className={input} value={lookup} required disabled={busy||camera} onChange={e=>setLookup(e.target.value)} placeholder="@username or HRM-YYYY-000000"/></label>
        {camera&&<Camera done={text=>{setLookup(text);setCamera(false)}}/>}
        <div className="flex flex-wrap gap-3"><button type="button" className="rounded-xl border px-4 py-3" disabled={busy} onClick={()=>setCamera(!camera)}>{camera?'Close camera':'Scan QR'}</button>
        <button className={button} disabled={busy||camera||!lookup.trim()}>Verify member</button></div>
      </form>:<>
        <p className="text-sm">{quote.outlet}</p>
        {settlement&&<p className="text-sm">Scan valid for 5 minutes. Stock is held only after submission. If interrupted, check Sales &amp; load before retrying. Never charge twice.</p>}
        {quote.balance!==undefined&&<aside className="rounded-xl bg-slate-100 p-4">Available City load ₱{quote.balance} · Deduction ₱{debit}
          {short&&<p role="alert" className="text-red-700">Insufficient load. Request ₱{debit-quote.balance} more in City load wallet or reduce the quantity.</p>}</aside>}
        <h2 className="text-xl font-bold">@{quote.username} · {quote.member_id}</h2>
        <p>₱{quote.price} per bottle · {Math.min(quote.count,5)}/5 verified · {quote.count>=5?'Loyalty member':'Registered member'}</p>
        {quote.stock.length?<label className="block">Scent<select className={input} disabled={busy} value={product} onChange={e=>{setConfirmed(false);setProduct(e.target.value);setQuantity(1)}}>
          <option value="">Select a scent</option>{quote.stock.map(s=><option value={s.id} key={s.id}>{s.name} · {s.available} available</option>)}</select></label>:<p>No eligible bottles in stock. Do not take payment.</p>}
        {product&&<label className="block">Bottles<select className={input} disabled={busy} value={quantity} onChange={e=>setQuantity(Number(e.target.value))}>
          {Array.from({length:Math.min(available,quote.limit)},(_,i)=><option key={i}>{i+1}</option>)}</select></label>}
        {quote.count<5&&<p className="text-sm">Up to {quote.limit} at ₱{quote.price}. Start a new receipt for bottles at the loyalty price.</p>}
        {product&&<p className="text-lg font-semibold">Total · ₱{quote.price*quantity}</p>}
        {settlement&&product&&<fieldset disabled={busy} className="space-y-3">
          <label>Payment method<select className={input} value={method} onChange={e=>{setMethod(e.target.value);setConfirmed(false)}}><option value="cash">Cash</option><option value="gcash">GCash</option></select></label>
          <label>Unique receipt or GCash reference<input className={input} value={reference} onChange={e=>{setReference(e.target.value);setConfirmed(false)}}/></label>
          <label>Amount received (₱)<input className={input} type="number" value={amount} onChange={e=>{setAmount(e.target.value);setConfirmed(false)}}/></label>
          <label className="block"><input disabled={short||busy} type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> Payment received and bottles handed over</label>
        </fieldset>}
        <div className="flex flex-wrap gap-3"><button disabled={busy} onClick={()=>{setQuote(undefined);setError('')}}>Back</button>
        <button className={button} disabled={!product||busy||short||quantity>available||(settlement&&(!confirmed||Number(amount)!==quote.price*quantity||!/^[a-z0-9_-]{6,100}$/i.test(reference.trim())))} onClick={()=>void send(true)}>{settlement?'Submit for review':'Confirm test payment & handover'}</button></div>
      </>}
      {error&&<p role="alert" className="text-red-700">{error}</p>}
    </section>
  </main>
}
