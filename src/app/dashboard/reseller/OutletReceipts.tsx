'use client'

import {useEffect,useState} from 'react'
import type {Purchase,PurchaseReport} from '../../lib/outletPurchaseHistory'
import styles from './MemberCards.module.css'

const money=(value:number)=>value.toLocaleString('en-PH',{style:'currency',currency:'PHP'})
const date=(r:Purchase)=>new Date(r.submitted_at).toLocaleString('en-PH',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Manila'})+' PHT'
const outlet=(r:Purchase)=>(r.channel==='branch'?'Branch':'City Distributor')+' · @'+r.outlet
const method=(r:Purchase)=>r.method==='gcash'?'GCash':'Cash'
const button='rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold disabled:opacity-40'

function downloadReceipt(r:Purchase){
  const canvas=document.createElement('canvas')
  canvas.width=1080
  canvas.height=1270
  const ctx=canvas.getContext('2d')
  if(!ctx)throw Error()
  ctx.fillStyle='#fff'
  ctx.fillRect(0,0,1080,1270)
  ctx.fillStyle='#0d2046'
  ctx.fillRect(0,0,1080,210)
  function line(text:string,y:number,size:number,color='#0d2046',bold=false){
    if(!ctx)return
    ctx.fillStyle=color
    ctx.font=(bold?'bold ':'')+size+'px "Segoe UI", sans-serif'
    ctx.fillText(text,64,y,952)
  }
  line('HIROMA DIGITAL',80,34,'#f3d48d',true)
  line('Verified purchase',160,55,'#ffffff',true)
  const fields=[
    ['RECEIPT NUMBER',r.receipt],['DATE & TIME',date(r)],['OUTLET',outlet(r)],
    ['PRODUCT',r.name],['QUANTITY & UNIT PRICE',r.units+' × '+money(r.price)],
    ['PAYMENT METHOD',method(r)],['LOYALTY SAVINGS',money(r.savings)]
  ]
  fields.forEach(([label,value],i)=>{
    line(label,280+i*116,24,'#516381',true)
    line(value,329+i*116,36)
  })
  ctx.fillStyle='#e6f5ef'
  ctx.fillRect(0,1070,1080,200)
  line('TOTAL PAID',1140,27,'#086052',true)
  line(money(r.price*r.units),1220,62,'#086052',true)
  const link=document.createElement('a')
  link.href=canvas.toDataURL('image/png')
  link.download='Hiroma-Receipt-'+r.receipt+'.png'
  document.body.appendChild(link)
  link.click()
  link.remove()
}

function PurchaseCard({r}:{r:Purchase}){
  const [failed,setFailed]=useState(false)
  return <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div><h3 className="break-all text-lg font-bold">{r.name}</h3>
        <p className="text-sm text-slate-600">{date(r)}</p></div>
      <span className={'rounded-full px-3 py-1 text-xs font-bold '+(r.approved?'bg-emerald-50 text-emerald-800':r.approved===null?'bg-amber-50 text-amber-900':'bg-red-50 text-red-800')}>
        {r.approved?'✓ Verified':r.approved===null?'Pending review':'Rejected'}
      </span>
    </header>
    <dl className="my-4 grid gap-4 border-y border-slate-200 py-4 text-sm sm:grid-cols-2 lg:grid-cols-3 [&_dt]:mb-1 [&_dt]:text-xs [&_dt]:text-slate-600 [&_dd]:break-words [&_dd]:font-semibold">
      <div><dt>Receipt number</dt><dd className="break-all">{r.receipt}</dd></div>
      <div><dt>Outlet</dt><dd>{outlet(r)}</dd></div>
      <div><dt>Payment method</dt><dd>{method(r)}</dd></div>
      <div><dt>Quantity × unit price</dt><dd>{r.units} {r.units===1?'bottle':'bottles'} × {money(r.price)}</dd></div>
      {r.approved&&<div><dt>Loyalty savings</dt><dd className="text-emerald-800">{money(r.savings)}</dd></div>}
    </dl>
    <footer className="flex flex-wrap items-center justify-between gap-3">
      <div><p className="text-xs text-slate-600">{r.approved?'Total paid':'Order total'}</p><strong className="text-2xl">{money(r.units*r.price)}</strong></div>
      {r.approved?<button className="rounded-xl bg-[#0d2046] px-5 py-3 text-sm font-semibold text-white" onClick={()=>{try{downloadReceipt(r);setFailed(false)}catch{setFailed(true)}}}>Download receipt ↓</button>:
        <p className="text-sm">Contact the outlet before paying again.</p>}
    </footer>
    {failed&&<p role="alert">Unable to save the receipt. Please try another browser.</p>}
  </article>
}

export default function OutletReceipts(){
  const [page,go]=useState(1)
  const [data,setData]=useState<PurchaseReport>()
  const [failed,setFailed]=useState(false)
  const [attempt,retry]=useState(0)
  useEffect(()=>{
    let controller:AbortController|undefined
    async function refresh(){
      if(document.hidden)return
      controller?.abort()
      controller=new AbortController()
      const {signal}=controller
      try{
        const res=await fetch('/api/v3/affiliate-history?view=purchases&page='+page,{cache:'no-store',signal})
        if(!res.ok)throw Error()
        const report=await res.json()
        if(!signal.aborted){setData(report);setFailed(false)}
      }catch{if(!signal.aborted)setFailed(true)}
    }
    void refresh()
    document.addEventListener('visibilitychange',refresh)
    const timer=setInterval(refresh,30000)
    return ()=>{controller?.abort();clearInterval(timer);document.removeEventListener('visibilitychange',refresh)}
  },[page,attempt])
  if(failed)return <p role="alert">Purchase history unavailable. <button className={button} onClick={()=>{setFailed(false);setData(undefined);retry(n=>n+1)}}>Retry</button></p>
  if(!data)return <p role="status">Loading purchases…</p>
  const pages=Math.ceil(data.total/10)
  function change(n:number){setData(undefined);go(n)}
  return <section className="space-y-4 text-[#0d2046]">
    <header><h1 className="text-2xl font-bold">My Purchases</h1>
      <p className="mt-1 text-sm text-slate-600">Lifetime totals include verified Branch and City Distributor purchases only.</p></header>
    <div className="grid gap-3 sm:grid-cols-3">
      {[[styles.sapphire,'Bottles purchased',data.bottles],[styles.bronze,'Total spent',money(data.spent)],[styles.emerald,'Loyalty savings',money(data.saved)]].map(([tone,label,value])=>
        <div key={label} className={[styles.surface,styles.balance,tone].join(' ')}>
          <span className={styles.label}>{label}</span><strong className={styles.amount}>{value}</strong>
        </div>)}
    </div>
    <h2 className="font-bold">Purchase history · {data.total}</h2>
    {!data.total&&<p>No receipts yet. If a purchase is missing, contact the outlet before paying again.</p>}
    {data.rows.map(r=><PurchaseCard key={r.receipt} r={r}/>)}
    {pages>1&&<nav aria-label="Purchase pages" className="flex items-center justify-center gap-3 text-sm">
      <button className={button} disabled={page<=1} onClick={()=>change(page-1)}>Previous</button>
      {page} / {pages}
      <button className={button} disabled={page>=pages} onClick={()=>change(page+1)}>Next</button>
    </nav>}
  </section>
}
