'use client'
import {useEffect,useState} from 'react'
import styles from './MemberCards.module.css'

type Group={stage:number;members:number}

export default function ReferralProgress({details=false,member=true}:{details?:boolean;member?:boolean}){
  const [counts,setCounts]=useState<number[]>()
  const [failed,setFailed]=useState(false)
  const [retry,setRetry]=useState(0)
  useEffect(()=>{
    const controller=new AbortController()
    let busy=false
    async function refresh(){
      if(busy||document.hidden)return
      busy=true
      try{
        const res=await fetch('/api/v3/affiliate-history?view=progress',{cache:'no-store',signal:controller.signal})
        if(!res.ok)throw Error()
        const groups:Group[]=await res.json()
        if(!Array.isArray(groups))throw Error()
        const next=[0,0,0,0,0,0]
        for(const {stage,members} of groups){
          if(!Number.isInteger(stage)||stage<0||stage>5||!Number.isSafeInteger(members)||members<1||next[stage])throw Error()
          next[stage]=members
        }
        if(!controller.signal.aborted){setCounts(next);setFailed(false)}
      }catch{
        if(!controller.signal.aborted)setFailed(true)
      }finally{busy=false}
    }
    void refresh()
    const timer=setInterval(refresh,30000)
    document.addEventListener('visibilitychange',refresh)
    return ()=>{controller.abort();clearInterval(timer);document.removeEventListener('visibilitychange',refresh)}
  },[retry])

  const total=counts?.reduce((sum,n)=>sum+n,0)??0
  const bottles=counts?.reduce((sum,n,i)=>sum+n*i,0)??0
  const percent=total?100*bottles/(5*total):0
  const panel=(
    <>
      <span className={styles.label}>
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
          <path d="M4 10v11h16V10M2 6h20v4H2zM12 6v15M12 6C12 1 6 0 6 4q0 2 6 2Zm0 0c0-5 6-6 6-2q0 2-6 2Z"/>
        </svg>
        Rewards Progress
      </span>
      {failed?<p role="alert" className="mt-3 text-sm">Progress unavailable. <button className="underline" onClick={()=>{setFailed(false);setCounts(undefined);setRetry(n=>n+1)}}>Retry</button></p>
        :!counts?<span className={styles.amount}>…</span>:<>
          {total>0?<><strong className={styles.amount}>{bottles} of {total*5} <span className="text-sm font-medium">verified bottles</span></strong>
            <span className={styles.note}>{total} {total===1?'member':'members'} linked to you · First 5 bottles each</span>
            <span className="mt-2 flex items-center gap-3">
              <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/20"><span className="block h-full bg-[#ffe1a1]" style={{width:percent+'%'}}/></span>
              <span className="text-xs font-semibold">{Math.floor(percent)}%</span>
            </span></>
            :<><strong className={styles.amount}>0 <span className="text-sm font-medium">verified bottles</span></strong>
              <span className={styles.note}>Tracks the first 5 verified bottles per linked member.</span></>}
        </>}
      {!failed&&!details&&<span className="mt-2 block text-xs font-semibold text-amber-100">View progress →</span>}
    </>
  )
  const skin=styles.surface+' '+styles.balance+' '+styles.violet
  if(!details)return failed?<div className={skin}>{panel}</div>:<a href={member?'#referrals':'/dashboard/reseller/genealogy'} className={skin}>{panel}</a>
  return <section className="space-y-4">
    <div className={skin}>{panel}</div>
    <div className="rounded-2xl bg-white p-5 shadow-sm">
      <h2 className="font-bold">First five verified bottles per referral</h2>
      <p className="my-3 text-sm">Each direct referral counts up to five bottles. Repeat purchases after the fifth do not increase this progress.</p>
      {!failed&&counts&&total>0&&<table className="w-full text-left text-sm">
        <thead><tr><th className="py-2">Verified bottles</th><th className="text-right">Direct referrals</th></tr></thead>
        <tbody>{counts.map((n,i)=><tr key={i} className="border-t border-slate-200"><td className="py-2">{i} / 5 {i===5?'· Complete':''}</td><td className="text-right tabular-nums">{n}</td></tr>)}</tbody>
      </table>}
      <p className="my-4 text-sm">Registration alone earns no commission. Check <a className="underline" href="#wallet">My Wallet</a> for actual credits.</p>
      <a href="#affiliate" className="font-semibold text-blue-800">Share my affiliate link →</a>
    </div>
  </section>
}
