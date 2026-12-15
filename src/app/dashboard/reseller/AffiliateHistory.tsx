'use client'
import {useEffect,useState} from 'react'

type Purchase = {
  username:string; outlet:string; quantity:number; unit_price:number
  purchased:string; reversed:boolean; reward:number;contribution:number
}
type Report={affiliate:string;sponsorship:string;awarded:string; unlocked:boolean; count:number; rows:Purchase[]
  pool:{directs:number;bottles:number;shares:number;estimate:number;funded:number}|null
  awards:{period:string;shares:number;centavos:number}[]|null}
const pesos=new Intl.NumberFormat('en-PH',{style:'currency',currency:'PHP'})
const date=new Intl.DateTimeFormat('en-PH',{timeZone:'Asia/Manila',dateStyle:'medium',timeStyle:'short'})

export default function AffiliateHistory({summary=false}:{summary?:boolean}){
  const [page,setPage]=useState(1)
  const [report,setReport]=useState<Report>()
  const [error,setError]=useState(false)
  useEffect(()=>{
    const controller=new AbortController()
    const signal=controller.signal
    async function load(){
      try{
        const res=await fetch('/api/v3/affiliate-history?page='+page,{cache:'no-store',signal})
        if(!res.ok)throw Error()
        const data=await res.json()
        if(!signal.aborted){setReport(data);setError(false)}
      }catch{if(!signal.aborted)setError(true)}
    }
    void load()
    window.addEventListener('focus',load)
    const timer=setInterval(()=>{if(!document.hidden)void load()},30000)
    return ()=>{clearInterval(timer);controller.abort();window.removeEventListener('focus',load)}
  },[page])
  if(error)return <p role="alert">Affiliate history unavailable. Refresh to retry.</p>
  if(!report)return <p role="status">Loading affiliate earnings…</p>
  const total=Number(report.affiliate)+Number(report.sponsorship)+Number(report.awarded)/100
  const Card=summary?'a':'div'
  const cards=[
    ['Total rewards',total,'After reversals'],
    ['Pending balance',report.unlocked?0:total,'Unlocks at 5 verified bottles'],
    ['Available balance',report.unlocked?total:0,'Subject to payout checks']
  ] as const
  function move(delta:number){setReport(undefined);setPage(page+delta)}
  return <section className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
      <span className="font-medium text-slate-600">V3 simulation · No real payouts</span>
      {summary&&<a className="font-semibold text-blue-800" href="#referrals">Direct purchase history →</a>}
    </div>
    <div className="grid gap-3 sm:grid-cols-3">
      {cards.map(([label,amount,note],i)=><Card key={label} href={summary?'#wallet':undefined}
        className={'rounded-2xl border border-slate-200 border-t-4 bg-white p-4 shadow-sm '+['border-t-blue-700','border-t-amber-500','border-t-emerald-600'][i]}>
        <span className="text-sm font-medium">{label}</span>
        <strong className="my-1 block text-2xl tabular-nums">{pesos.format(amount)}</strong>
        <span className="text-xs text-slate-600">{note}</span>
      </Card>)}
    </div>
    <div className="flex flex-wrap gap-x-6 gap-y-2 rounded-xl bg-white px-4 py-3 text-sm">
      <span>Affiliate <strong>{pesos.format(Number(report.affiliate))}</strong></span>
      <span>Sponsorship <strong>{pesos.format(Number(report.sponsorship))}</strong></span>
      <span>Settled pool <strong>{pesos.format(Number(report.awarded)/100)}</strong></span>
    </div>
    {!summary&&<details className="rounded-xl bg-[#10254c] p-5 text-sm text-white">
      <summary className="cursor-pointer font-bold">Nationwide Performance Pool · {report.pool?.shares??0} qualified shares this month</summary>
      <p className="mt-3">Active directs {report.pool?.directs??0}/5 · Qualifying bottles {report.pool?.bottles??0}/10</p>
      <p>Your direct purchases contributed {pesos.format(report.pool?.funded??0)} to the shared fund. Estimated individual share {pesos.format((report.pool?.estimate??0)/100)}.</p>
      <p className="mt-2 text-slate-300">Approved resellers and dealers need monthly KYC clearance, good standing, five active direct buyers and ten qualifying bottles. Distributors participate through their linked personal reseller account. Estimates are excluded from balances.</p>
      {report.awards?.map(a=><p key={a.period}>{a.period} · {a.shares} shares · {pesos.format(a.centavos/100)}</p>)}
    </details>}
    {!summary&&<article id="transactions" className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h2 className="text-lg font-bold">Direct purchase history</h2>
      <p className="mb-4 text-sm text-slate-600">First five verified bottles earn ₱50 each. New qualifying repeat purchases earn the direct sponsor ₱10 per bottle and contribute ₱10 per bottle to the nationwide pool. Philippine time.</p>
      {!report.count?<p className="border-t py-6 text-center text-sm">No confirmed purchases from your direct referrals yet.</p>:
      report.rows.map((r,i)=><div key={i} className="flex flex-wrap justify-between gap-2 border-t border-slate-100 py-4 text-sm">
        <div><strong>@{r.username}</strong><p>{r.outlet} · {r.quantity} × ₱{r.unit_price}</p>
          <time className="text-xs text-slate-500">{date.format(new Date(r.purchased))}</time></div>
        <div className="text-right"><strong>{pesos.format(r.reward)}</strong>
          <p className="text-xs">{r.unit_price===249?'Affiliate':'Sponsorship · '+pesos.format(r.contribution)+' to pool'}</p>
          <p className="text-xs text-slate-600">{r.reversed?'Reversed':!r.reward?'Not eligible':report.unlocked?'Unlocked':'Pending activation'}</p></div>
      </div>)}
      {report.count>10&&<div className="flex justify-between text-sm">
        <button disabled={page===1} onClick={()=>move(-1)}>Previous</button>
        <span>{page} of {Math.ceil(report.count/10)}</span>
        <button disabled={page*10>=report.count} onClick={()=>move(1)}>Next</button>
      </div>}
    </article>}
  </section>
}
