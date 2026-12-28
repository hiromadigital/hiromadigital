'use client'
import styles from './MemberCards.module.css'
import UsernameBadge from '@/app/components/UsernameBadge'
import AffiliateCard from './AffiliateCard'

import VerifiedBalances from './VerifiedBalances'

export type Progress = {bottles:number;goal:number;activated_at:string|null;v3:{minimum?:number;emailVerified?:boolean;link:string;directs:number;retail:number;loyalty:number;tier?:string|null;reseller:number}}

export default function EnrollmentProgress({name,username,progress}:{username:string;name:string;progress:Progress}) {
  const {bottles,goal,v3}=progress
  const srp=v3.retail
  const member=v3.loyalty
  const remaining=goal-bottles
  return <div className="mx-auto max-w-6xl space-y-5 py-2">
    {v3.emailVerified===false&&<aside className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4 text-[#0d2046]">
      <div><h2 className="font-bold">Verify your email</h2>
        <p className="mt-1 text-sm">Keep using your dashboard. You can verify later, before withdrawal.</p>
        <p className="mt-1 text-xs">Use <strong className="break-all">{username}</strong> to sign in until you verify your email.</p>
      </div>
      <a href="#verification" className="rounded-xl bg-[#0d2046] px-4 py-2.5 text-sm font-semibold text-white">Verify email →</a>
    </aside>}
    <header className="flex flex-wrap items-center justify-between gap-2">
      <div><h1 className="text-2xl font-bold tracking-tight">Welcome, {name.split(' ')[0]}!</h1><UsernameBadge username={username}/></div>
      <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-900">{v3?.tier==='reseller'?'Business Reseller':v3?.tier==='dealer'?'Authorized Dealer':v3?(remaining?'Registered Member':'Loyalty Member'):'Activation in progress'}</span>
    </header>
    <a href="#guide" className="inline-flex items-center gap-2 rounded-full bg-[#0d2046] px-5 py-3 text-sm font-semibold text-white">
      <span aria-hidden="true" className="text-amber-200">▶</span> How It Works · 4:32
    </a>
    <VerifiedBalances/>
    {!v3.tier&&<a href="#upgrade" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4 text-[#102449]">
      <div><strong>Upgrade to Reseller</strong><p className="mt-1 text-sm">10 perfumes + 1 free tester · ₱1,990 cash on pickup at Sogod HQ</p></div>
      <span className="text-sm font-bold">View package →</span>
    </a>}
    {v3?.tier==='reseller'&&<p>₱{v3.reseller} each from {v3.minimum} bottles per order</p>}
    <div className="grid gap-5 lg:grid-cols-[1.45fr_1fr]">
      <div className="space-y-4">
        <section className={`rounded-3xl p-5 sm:p-7 ${styles.surface} ${styles.progress}`}>
          <div className="flex items-center justify-between text-xs font-bold tracking-widest" style={{color:'#efd389'}}>
            <span>{'LOYALTY PROGRESS'}</span><span>{Math.floor(bottles*100/goal)}%</span>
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
          <div className="text-base font-semibold">{v3.tier==='reseller'?'Business reseller pricing active':v3&&!remaining?'Loyalty pricing unlocked':remaining+' more '+(remaining===1?'bottle':'bottles')+' to unlock '+('₱'+member+' loyalty pricing')}</div>
          <p className="mt-1 text-xs leading-5 opacity-80">Show your Digital ID at Loyalty checkout. Stamps post after payment and handover are verified.</p>
        </section>
        <p className="text-sm text-slate-600">{v3.tier==='reseller'?'Your price depends on the quantity in each order.':'Start a new receipt after bottle five for the loyalty price.'} Check My Purchases for receipt status.</p>
        <div className="grid grid-cols-2 gap-3">
          {(v3.tier==='reseller'?(v3.minimum===1?['Wholesale']:['Below wholesale minimum',v3.minimum+' or more bottles']):[(v3&&!remaining)?'Regular price':'Current price','Loyalty price']).map((label,i)=><div key={label} className={`rounded-2xl ${styles.surface} ${styles.price} ${i?styles.gold:''}`}>
            <div className="text-xs font-medium">{label}</div>
            <strong className="block py-1 text-2xl">{'₱'+(v3.tier==='reseller'?(i||v3.minimum===1?v3.reseller:member):i?member:srp)}</strong>
            <div className="text-xs">{v3.tier==='reseller'?'Per bottle':i?`Save ₱${srp-member} per bottle`:'Per eligible bottle'}</div>
          </div>)}
        </div>
      </div>
      <AffiliateCard {...v3}/>
    </div>
  </div>
}
