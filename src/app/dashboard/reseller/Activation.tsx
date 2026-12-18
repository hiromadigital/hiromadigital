'use client'
import {useState,useEffect} from 'react'
import Link from 'next/link'
import AffiliateHistory from './AffiliateHistory'
import AffiliateCard from './AffiliateCard'

export type Progress = {bottles:number;goal:number;activated_at:string|null;v3?:{minimum?:number;emailVerified?:boolean;preview?:boolean;link:string;directs:number;retail:number;loyalty:number;tier?:string|null;reseller:number}}

import UsernameBadge from '@/app/components/UsernameBadge'
export default function Activation({name,username,progress}:{username?:string;name:string;progress:Progress}) {
  const {bottles,goal,v3}=progress
  const [catalog,setPrices]=useState<{price:number;reseller_price:number}|null>(null)
  const prices=v3?{price:v3.retail,reseller_price:v3.loyalty}:catalog
  useEffect(()=>{
    if(v3)return
    const controller=new AbortController()
    fetch('/api/reseller/pricing',{cache:'no-store',signal:controller.signal})
      .then(async r=>{if(r.ok)setPrices(await r.json())}).catch(()=>{})
    return ()=>controller.abort()
  },[v3])
  const srp=prices?.price??0
  const member=prices?.reseller_price??0
  const remaining=goal-bottles
const benefits = [
  ['Member pricing',prices ? `Pay ₱${member} per qualifying bottle from bottle 11 onward.` : 'Member pricing starts on bottle 11.'],
  ['Retail margin',prices ? `Buy at ₱${member} and sell at ₱${srp} for a potential ₱${srp-member} gross margin.` : 'View current prices before checkout.'],
  ['Sales dashboard','Track your sales, purchases and team activity.'],
  ['Product Matching Rewards','1 eligible product unit on the left and 1 on the right form a pair. Qualified pairs share the weekly pool.'],
  ['Team Sales Commission','Earn commissions on qualifying product purchases across eligible levels of your referral network.'],
  ['Earnings Wallet','Review credited earnings and available withdrawals.'],
]


  return <div className="mx-auto max-w-6xl space-y-5 py-2">
    <header className="flex flex-wrap items-center justify-between gap-2">
      <div><h1 className="text-2xl font-bold tracking-tight">Welcome, {name.split(' ')[0]}!</h1>{username&&<UsernameBadge username={username}/>}</div>
      <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-900">{v3?.tier==='reseller'?'Business Reseller':v3?.tier==='dealer'?'Authorized Dealer':v3?(remaining?'Registered Member':'Loyalty Member'):'Activation in progress'}</span>
    </header>
    {v3&&<AffiliateHistory summary/>}
    {v3?.tier==='reseller'&&<p>Approved reseller price · ₱{v3.reseller} per bottle</p>}
    <div className="grid gap-5 lg:grid-cols-[1.45fr_1fr]">
      <div className="space-y-4">
        <section className="rounded-3xl p-5 shadow-lg sm:p-7" style={{background:'radial-gradient(ellipse at 90% 0%,#234779,#0d2046 45%,#060e29)',color:'white'}}>
          <div className="flex items-center justify-between text-xs font-bold tracking-widest" style={{color:'#efd389'}}>
            <span>{v3?'LOYALTY PROGRESS':'MEMBERSHIP PROGRESS'}</span><span>{Math.floor(bottles*100/goal)}%</span>
          </div>
          <div className="mt-5 flex items-baseline gap-2"><strong className="text-5xl">{bottles}</strong><span className="text-lg opacity-80">of {goal} bottles</span></div>
          <div role="progressbar" aria-label="Verified bottles" aria-valuenow={bottles} aria-valuemin={0} aria-valuemax={goal} className="mt-4 h-2 overflow-hidden rounded-full bg-white/15">
            <div className="h-full rounded-full bg-gradient-to-r from-amber-500 to-amber-200" style={{width:bottles*100/goal+'%'}}/>
          </div>
          <ol aria-label="Bottle stamps" className="my-5 grid grid-cols-5 gap-2">
            {Array.from({length:goal},(_,i)=>{
              const earned=i<bottles
              return <li key={i} aria-label={'Bottle '+(i+1)+(earned?' verified':' remaining')} className="flex flex-col items-center gap-1 rounded-xl border py-3 text-xs font-bold"
                style={{borderColor:earned?'#e8c66d':'#ffffff20',background:earned?'#eac46220':'#ffffff08',color:earned?'#ffdd82':'#bec9df'}}>
                <div aria-hidden className="flex flex-col items-center" style={{opacity:earned?1:.45}}>
                  <div className="h-2 w-4 rounded-t-sm" style={{background:'linear-gradient(90deg,#667187,#fff,#8894ac)'}}/>
                  <div className="h-1 w-3 bg-slate-400"/>
                  <div className="flex h-10 w-8 items-center justify-center rounded-lg border border-white/40 shadow-lg" style={{background:earned?'linear-gradient(100deg,#935814,#fff2a6,#db9425,#784617)':'linear-gradient(100deg,#273a5b,#99b2d6,#40597f,#182b4e)'}}>
                    <span className="w-full bg-[#07132c] py-1 text-center font-serif text-[9px] text-white">HM</span>
                  </div>
                </div>
                {earned?'✓':i+1}
              </li>
            })}
          </ol>
          <div className="text-base font-semibold">{v3&&!remaining?'Loyalty pricing unlocked':remaining+' more '+(remaining===1?'bottle':'bottles')+' to unlock '+(v3?'₱'+member+' loyalty pricing':'member pricing')}</div>
          <p className="mt-1 text-xs leading-5 opacity-80">Your first bottle counts. Each eligible bottle adds a stamp once payment and delivery are confirmed.</p>
          {!v3 && <Link href="/dashboard/reseller/orders#place-order" className="mt-5 block rounded-xl py-3 text-center text-sm font-bold" style={{background:'#ebcb77',color:'#081534'}}>Shop at a Branch or Hiroma Main →</Link>}
        </section>
        {v3 && <a href="#shop" className="block rounded-xl bg-[#ebcb77] py-3 text-center text-sm font-bold">Shop Products →</a>}
        <p className="text-sm text-slate-600">{v3?'Proposed V3 prices · Loyalty pricing starts with your sixth eligible bottle.':'Buying in person? Show your Digital ID at a participating City Distributor for a cash purchase.'}</p>
        <div className="grid grid-cols-2 gap-3">
          {[(v3&&!remaining)?'Regular price':'Current price',v3?'Loyalty price':'After activation'].map((label,i)=><div key={label} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="text-xs font-medium text-slate-500">{label}</div>
            <strong className={'block py-1 text-2xl '+(i?'text-emerald-700':'text-[#0d2046]')}>{prices?'₱'+(i?member:srp):'—'}</strong>
            <div className="text-xs text-slate-500">{i && prices?`Save ₱${srp-member} per bottle`:'Per eligible bottle'}</div>
          </div>)}
        </div>
      </div>
      {v3?<AffiliateCard {...v3}/>:<section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <h2 className="text-lg font-bold">What you’ll unlock</h2>
        <ul className="mt-2 divide-y divide-slate-100">{benefits.map(([title,text])=><li key={title} className="flex gap-3 py-4">
          <svg aria-hidden width="32" height="32" viewBox="0 0 24 24" className="shrink-0 rounded-xl bg-amber-50 p-2 text-amber-800" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="4" y="10" width="16" height="12" rx="3"/><path d="M7 10V7a5 5 0 0 1 10 0v3M12 14v4"/></svg>
          <div><strong className="text-sm">{title}</strong><p className="mt-1 text-xs leading-5 text-slate-500">{text}</p></div>
        </li>)}</ul>
        <Link href="/dashboard/reseller/orders/history" className="text-sm font-semibold text-blue-700">View purchase history →</Link>
      </section>}
    </div>
  </div>
}
