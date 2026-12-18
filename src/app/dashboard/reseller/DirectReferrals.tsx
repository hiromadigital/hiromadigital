'use client'

import {useEffect,useState} from 'react'
import styles from './MemberCards.module.css'

type Direct={username:string;full_name:string;verified_at:string;approved_tier:string|null;verified_bottles:number;bottles:number;earned:number}
type Sale={username:string;full_name:string;product:string;price:number;outlet:string;channel:string;nationwide_pool:number;available:boolean;settled_at:string;units:number;affiliate:number;sponsor_override:number}
type Report={registered:number;bottles:number;earned:number;total:number;rows:Direct[]}
type Summary={pending?:string;available?:string;earned:string;directs:number;affiliate:number;override:number;recent:{created_at:string;type:string;source_user:{username:string};amount:number;units:number}[]}

const money=(n:number)=>n.toLocaleString('en-PH',{style:'currency',currency:'PHP'})
const date=(s:string)=>new Date(s).toLocaleString('en-PH',{timeZone:'Asia/Manila',dateStyle:'medium',timeStyle:'short'})
const button='rounded-lg border px-3 py-2 text-sm font-semibold disabled:opacity-40'

function useReport<T>(query:string){
  const [result,setResult]=useState<{query:string;data?:T}>()
  const [attempt,retry]=useState(0)
  useEffect(()=>{
    let controller:AbortController|undefined
    async function load(){
      if(document.hidden)return
      controller?.abort()
      controller=new AbortController()
      const {signal}=controller
      try{
        const response=await fetch('/api/v3/affiliate-history?view='+query,{cache:'no-store',signal})
        if(!response.ok)throw Error()
        const data=await response.json()
        if(!signal.aborted)setResult({query,data})
      }catch{
        if(!signal.aborted)setResult({query})
      }
    }
    void load()
    const timer=setInterval(load,30000)
    document.addEventListener('visibilitychange',load)
    return ()=>{controller?.abort();clearInterval(timer);document.removeEventListener('visibilitychange',load)}
  },[query,attempt])
  const current=result?.query===query?result:undefined
  const status=current?<p role="alert">Referral data unavailable. <button className={button} onClick={()=>retry(x=>x+1)}>Retry</button></p>:<p role="status">Loading referrals…</p>
  return {data:current?.data,status}
}

export function useSponsorRewards(member=false){
  return useReport<Summary>(member?'dashboard':'legacy')
}

function Pages({page,total,go}:{page:number;total:number;go:(n:number)=>void}){
  if(total<=10&&page===1)return null
  return <div className="flex items-center justify-center gap-3 py-3 text-sm">
    <button className={button} disabled={page===1} onClick={()=>go(page-1)}>Previous</button>
    {page} / {Math.ceil(total/10)}
    <button className={button} disabled={page*10>=total} onClick={()=>go(page+1)}>Next</button>
  </div>
}

export function Purchases({username}:{username?:string}){
  const [page,go]=useState(1)
  const {data,status}=useReport<{rows:Sale[];total:number}>((username?'directs&buyer='+encodeURIComponent(username):'credits')+'&page='+page)
  if(!data)return status
  return <section id="reward-details" className="mt-3 space-y-3 rounded-2xl border border-slate-200 bg-white p-4 text-sm text-[#0d2046]">
    {!username&&<h3 className="font-bold">Referral transactions · All time</h3>}
    {!data.total&&<p>{username?'No verified purchases yet.':'No verified referral credits yet.'}</p>}
    {data.rows.map((sale,i)=><Transaction key={page+'-'+i+'-'+sale.settled_at+'-'+sale.username} sale={sale}/>)}
    <Pages page={page} go={go} total={data.total}/>
  </section>
}

function Transaction({sale:s}:{sale:Sale}){
  const [open,toggle]=useState(true)
  const earned=s.affiliate+s.sponsor_override
  const type=s.affiliate&&s.sponsor_override?'Affiliate + override':s.affiliate?'Affiliate reward':'Sponsorship override'
  return <article className="overflow-hidden rounded-xl border border-slate-200">
    <button type="button" aria-expanded={open} onClick={()=>toggle(!open)}
      className="flex w-full flex-wrap items-center justify-between gap-2 bg-slate-50 p-4 text-left">
      <span className="min-w-0 break-words"><strong>{type}</strong> · @{s.username}
        <span className="mt-1 block text-xs text-slate-600">{date(s.settled_at)} PHT</span>
      </span>
      <strong className="text-base text-emerald-800">+{money(earned)} {open?'▴':'▾'}</strong>
    </button>
    {open&&<div className="space-y-3 p-4">
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-2 [&_dt]:text-slate-600 [&_dd]:break-words [&_dd]:text-right [&_dd]:font-semibold">
        <dt>Purchased by</dt><dd>{s.full_name}</dd>
        <dt>Product</dt><dd>{s.product}</dd>
        <dt>Quantity</dt><dd>{s.units} {s.units===1?'bottle':'bottles'} × {money(s.price)}</dd>
        <dt>Purchase total</dt><dd>{money(s.units*s.price)}</dd>
        <dt>Outlet</dt><dd>{s.channel==='branch'?'Branch':'City Distributor'} · @{s.outlet}</dd>
        {s.affiliate>0&&<><dt>Affiliate reward</dt><dd>{money(s.affiliate)}</dd></>}
        {s.sponsor_override>0&&<><dt>Sponsorship override</dt><dd>{money(s.sponsor_override)}</dd></>}
        <dt>Balance status</dt><dd className={s.available?'text-emerald-800':'text-amber-800'}>{s.available?'Available balance':'Pending balance'}</dd>
      </dl>
      {s.nationwide_pool>0&&<p className="rounded-lg bg-blue-50 p-3 text-xs">Nationwide pool · {money(s.nationwide_pool)} reserved by Hiroma. This amount is separate from your commission.</p>}
      <p className="text-xs text-slate-600">Withdrawals are not yet enabled.</p>
    </div>}
  </article>
}

export default function DirectReferrals(){
  const [page,go]=useState(1)
  const [q,search]=useState('')
  const [open,expand]=useState('')
  const {data,status}=useReport<Report>('directs&page='+page+'&q='+encodeURIComponent(q.trim()))
  return <section className="space-y-4 text-[#0d2046]">
    <div><h1 className="text-2xl font-bold">My Referrals</h1>
      <p className="mt-1 text-sm">People who registered through your affiliate link. Only verified purchases earn rewards. All times are Philippine time.</p>
    </div>
    <div className="grid gap-3 sm:grid-cols-3">
      {[[styles.sapphire,'Direct registrations',data?.registered],[styles.bronze,'Verified bottles',data?.bottles],[styles.emerald,'Your referral rewards',data&&money(data.earned)]].map(([tone,label,value])=>
        <div key={label} className={[styles.surface,styles.balance,tone].join(' ')}>
          <span className={styles.label}>{label}</span><strong className={styles.amount}>{value??'—'}</strong>
        </div>)}
    </div>
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
      <input type="search" maxLength={100} aria-label="Search referrals" className="mb-3 w-full max-w-md rounded-xl border border-slate-300 px-4 py-3 text-sm" placeholder="Search by name or username" value={q} onChange={e=>{go(1);expand('');search(e.target.value)}}/>
      {!data?status:<>
        {!data.total&&<p>{data.registered?'No matching referrals.':'No registrations yet. Share your affiliate link to invite someone.'}</p>}
        {data.rows.map(r=><article key={r.username} className="border-t border-slate-200 py-4">
          <div className="grid items-center gap-3 text-sm md:grid-cols-[2fr_1fr_auto]">
            <div className="break-words"><strong>{r.full_name}</strong> @{r.username}
              <p className="mt-1 text-slate-600">{r.approved_tier==='reseller'?'Reseller':r.approved_tier==='dealer'?'Dealer':r.verified_bottles>=5?'Loyalty member':'Registered member'} · Joined {date(r.verified_at)}</p>
            </div>
            <div>{r.bottles} {r.bottles===1?'bottle':'bottles'} · <strong className="text-emerald-800">{money(r.earned)}</strong></div>
            <button className={button} aria-expanded={open===r.username} onClick={()=>expand(open===r.username?'':r.username)}>{open===r.username?'Hide history':'Purchase history'}</button>
          </div>
          {open===r.username&&<Purchases username={r.username}/>}
        </article>)}
        <Pages page={page} go={n=>{go(n);expand('')}} total={data.total}/>
      </>}
    </div>
  </section>
}
