'use client'

import {useEffect,useTransition} from 'react'
import {useRouter} from 'next/navigation'

export default function Refresh(){
  const router=useRouter()
  const [pending,start]=useTransition()
  useEffect(()=>{
    const refresh=()=>{if(!document.hidden)start(()=>router.refresh())}
    const timer=setInterval(refresh,30000)
    document.addEventListener('visibilitychange',refresh)
    return ()=>{clearInterval(timer);document.removeEventListener('visibilitychange',refresh)}
  },[router])
  return <div className="flex items-center justify-between text-xs text-slate-600">
    Refreshes every 30 seconds while open
    <button className="rounded-lg border bg-white px-3 py-2 font-semibold" disabled={pending} onClick={()=>start(()=>router.refresh())}>{pending?'Refreshing…':'Refresh now'}</button>
  </div>
}
