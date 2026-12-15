'use client'
import ReferralProgress from './ReferralProgress'
import styles from './MemberCards.module.css'
import {useEffect,useState} from 'react'

type Report = {
  earned:string; pending:string; available:string; verified_bottles:number
  history:{bucket:'affiliate'|'override';amount:number;credited_at:string}[]
}
const money=new Intl.NumberFormat('en-PH',{style:'currency',currency:'PHP'})
const time=new Intl.DateTimeFormat('en-PH',{timeZone:'Asia/Manila',dateStyle:'medium',timeStyle:'short'})

export default function VerifiedBalances({wallet=false}:{wallet?:boolean}){
  const [report,setReport]=useState<Report>()
  const [failed,setFailed]=useState(false)
  const [retry,setRetry]=useState(0)
  useEffect(()=>{
    const controller=new AbortController()
    let busy=false
    async function refresh(){
      if(busy||document.hidden)return
      busy=true
      try{
        const response=await fetch('/api/v3/affiliate-history?view=verified',{cache:'no-store',signal:controller.signal})
        if(!response.ok)throw Error()
        const data=await response.json()
        if(!['earned','pending','available'].every(k=>typeof data[k]==='string'&&/^\d+$/.test(data[k]))||!Array.isArray(data.history))throw Error()
        if(!controller.signal.aborted){setReport(data);setFailed(false)}
      }catch{
        if(!controller.signal.aborted){setReport(undefined);setFailed(true)}
      }finally{busy=false}
    }
    void refresh()
    const timer=setInterval(refresh,30000)
    document.addEventListener('visibilitychange',refresh)
    return ()=>{controller.abort();clearInterval(timer);document.removeEventListener('visibilitychange',refresh)}
  },[retry])
  const cards=[
    ['Total rewards',report?.earned,'Verified affiliate and sponsorship credits',styles.sapphire],
    ['Pending balance',report?.pending,'Unlocks after your first 5 verified bottles',styles.bronze],
    ['Available balance',report?.available,'Withdrawals are not yet enabled',styles.emerald]
  ] as const
  const Card=wallet?'div':'a'
  return <section aria-label="Rewards and balances" className="space-y-3">
    <div className="flex items-center justify-between gap-2">
      <h2 className="text-sm font-semibold">Rewards and balances</h2>
      {!wallet&&<a className="text-sm font-semibold text-blue-800 hover:underline" href="#wallet">My Wallet →</a>}
    </div>
    <div className={wallet?"grid gap-3 sm:grid-cols-3":"grid gap-3 sm:grid-cols-2 xl:grid-cols-4"}>
      {cards.map(([label,value,note,color],index)=>
        <Card key={label} href={wallet?undefined:'#wallet'} className={`${styles.surface} ${styles.balance} ${color}`}>
          <span className={styles.label}>
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
              <path d={[
                'M8 3h8v6a4 4 0 0 1-8 0z M8 5H3q0 6 5 6 M16 5h5q0 6-5 6 M12 13v6 M7 21h10 M10 19h4',
                'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M12 6v6l4 2',
                'M20 8H5a2 2 0 0 1 0-4h13v4 M3 6v12q0 2 2 2h15V8 M21 12h-5a2 2 0 0 0 0 4h5z'
              ][index]}/>
            </svg>
            {label}</span>
          <strong className={styles.amount}>{value!==undefined?money.format(Number(value)):failed?'—':'…'}</strong>
          <span className={styles.note}>{note}</span>
        </Card>)}
      {!wallet&&<ReferralProgress/>}
    </div>
    {failed&&<p role="alert" className="text-sm">Could not load your balances. <button className="underline" onClick={()=>setRetry(n=>n+1)}>Retry</button></p>}
    {wallet&&<article className="space-y-3 rounded-2xl bg-white p-5 text-sm">
      <h3 className="font-bold">Recent reward credits</h3>
      <p>Registration alone earns no commission. Only verified purchases count. Credits post after Admin verifies payment and handover.</p>
      {report&&!report.history.length&&<p>No verified credits yet.</p>}
      {report?.history.map((row,i)=><div key={i} className="flex justify-between gap-2 border-t py-2">
        <div>{row.bucket==='affiliate'?'Affiliate reward':'Sponsorship override'}<p className="text-xs text-slate-600">{time.format(new Date(row.credited_at))} PHT</p></div>
        <strong>{money.format(row.amount)}</strong>
      </div>)}
    </article>}
  </section>
}
