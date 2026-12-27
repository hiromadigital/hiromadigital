'use client'
import {createContext,useContext,useEffect,useState} from 'react'

type Counts={amount:number;count:number;reseller:number;loyalty:number}
export const PayoutContext=createContext<Counts|null>(null)

export function usePendingPayouts(owner?:string){
  const [counts,setCounts]=useState<Counts|null>(null)
  useEffect(()=>{
    setCounts(null)
    if(!owner)return
    let controller:AbortController|undefined
    async function refresh(){
      if(document.hidden)return
      controller?.abort()
      const active=controller=new AbortController()
      try{
        const res=await fetch('/api/admin/payouts/pending-count',{cache:'no-store',signal:active.signal})
        if(res.status===401||res.status===403){if(!active.signal.aborted)setCounts(null);return}
        if(!res.ok)return
        const data:Counts=await res.json()
        if(!active.signal.aborted&&Number.isInteger(data.count)&&data.count===data.loyalty+data.reseller)setCounts(data)
      }catch{/* Retain the last successful count on connection loss. */}
    }
    void refresh()
    const timer=setInterval(refresh,30000)
    document.addEventListener('visibilitychange',refresh)
    window.addEventListener('focus',refresh)
    window.addEventListener('payout-reviewed',refresh)
    return ()=>{
      controller?.abort()
      clearInterval(timer)
      document.removeEventListener('visibilitychange',refresh)
      window.removeEventListener('focus',refresh)
      window.removeEventListener('payout-reviewed',refresh)
    }
  },[owner])
  return counts
}

export function PendingSummary(){
  const counts=useContext(PayoutContext)
  if(!counts)return null
  return <section aria-label="Pending payout requests" className="mb-5 flex flex-wrap items-center gap-3 rounded-2xl bg-[#0d2046] p-5 text-white">
    <div className="mr-auto"><h2 className="font-bold"><span className="mr-2 text-xl text-amber-300">{counts.count}</span>Awaiting review</h2>
      <p className="text-xs text-slate-200">All pending payouts · Updates every 30 seconds</p></div>
    <span className="rounded-xl bg-white/10 px-3 py-2 text-sm">Loyalty members · <strong>{counts.loyalty}</strong></span>
    <span className="rounded-xl bg-white/10 px-3 py-2 text-sm">Resellers · <strong>{counts.reseller}</strong></span>
  </section>
}
