'use client'
import UsernameBadge from '@/app/components/UsernameBadge'
import AffiliateCard from './AffiliateCard'

// Registration-only release. Missing ledger data must never look like a zero balance.
function BalanceCards({remaining,goal}:{remaining:number;goal:number}) {
  const cards = [
    {label:'Total rewards', status:'Not yet available', note:'Registration alone earns no rewards.', color:'border-t-blue-700'},
    {label:'Pending balance', status:'Not yet available', note:'Verified rewards will appear here before they unlock.', color:'border-t-amber-500'},
    {label:'Available balance', status:'Withdrawals locked', note:remaining>0
      ? `Complete ${goal} verified bottles to meet the purchase requirement.`
      : 'Purchase requirement met. Payouts are not yet enabled.', color:'border-t-emerald-600'},
  ]
  return <section aria-label="Rewards and balances" className="space-y-3">
    <div className="flex items-center justify-between gap-2">
      <h2 className="text-sm font-semibold">Rewards and balances</h2>
      <a className="text-sm font-semibold text-blue-800 hover:underline" href="#wallet">My Wallet →</a>
    </div>
    <div className="grid gap-3 sm:grid-cols-3">
      {cards.map(({label,status,note,color})=>
        <a key={label} href="#wallet" className={`rounded-2xl border border-slate-200 border-t-4 bg-white p-4 shadow-sm transition-shadow hover:shadow-md focus-visible:outline-2 focus-visible:outline-blue-700 ${color}`}>
          <span className="text-sm font-medium text-slate-600">{label}</span>
          <strong className="my-1 block text-lg tracking-tight">{status}</strong>
          <span className="block text-xs leading-5 text-slate-600">{note}</span>
        </a>)}
    </div>
  </section>
}

export type Progress = {bottles:number;goal:number;activated_at:string|null;v3:{link:string;directs:number;retail:number;loyalty:number;tier?:string|null;reseller:number}}

export default function EnrollmentProgress({name,username,progress}:{username:string;name:string;progress:Progress}) {
  const {bottles,goal,v3}=progress
  const srp=v3.retail
  const member=v3.loyalty
  const remaining=goal-bottles
  return <div className="mx-auto max-w-6xl space-y-5 py-2">
    <header className="flex flex-wrap items-center justify-between gap-2">
      <div><h1 className="text-2xl font-bold tracking-tight">Welcome, {name.split(' ')[0]}!</h1><UsernameBadge username={username}/></div>
      <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-900">{v3?.tier==='reseller'?'Business Reseller':v3?.tier==='dealer'?'Authorized Dealer':v3?(remaining?'Registered Member':'Loyalty Member'):'Activation in progress'}</span>
    </header>
    <BalanceCards remaining={remaining} goal={goal}/>
    {v3?.tier==='reseller'&&<p>Approved reseller price · ₱{v3.reseller} per bottle</p>}
    <div className="grid gap-5 lg:grid-cols-[1.45fr_1fr]">
      <div className="space-y-4">
        <section className="rounded-3xl p-5 shadow-lg sm:p-7" style={{background:'radial-gradient(ellipse at 90% 0%,#234779,#0d2046 45%,#060e29)',color:'white'}}>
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
          <div className="text-base font-semibold">{v3&&!remaining?'Loyalty pricing unlocked':remaining+' more '+(remaining===1?'bottle':'bottles')+' to unlock '+('₱'+member+' loyalty pricing')}</div>
          <p className="mt-1 text-xs leading-5 opacity-80">Purchase tracking is coming soon. Your Digital ID currently confirms membership only.</p>
        </section>
        <p className="text-sm text-slate-600">Proposed pricing from the sixth verified bottle. Shopping and rewards are not yet available.</p>
        <div className="grid grid-cols-2 gap-3">
          {[(v3&&!remaining)?'Regular price':'Current price','Loyalty price'].map((label,i)=><div key={label} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="text-xs font-medium text-slate-500">{label}</div>
            <strong className={'block py-1 text-2xl '+(i?'text-emerald-700':'text-[#0d2046]')}>{'₱'+(i?member:srp)}</strong>
            <div className="text-xs text-slate-500">{i?`Save ₱${srp-member} per bottle`:'Per eligible bottle'}</div>
          </div>)}
        </div>
      </div>
      <AffiliateCard {...v3}/>
    </div>
  </div>
}
