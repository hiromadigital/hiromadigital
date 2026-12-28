'use client'
import {useEffect,useState,useRef} from 'react'

type Notice={id:string;stamp:string;title:string;message:string;target:string;seen:boolean}
type Feed={unread:number;total:number;rows:Notice[]}
const endpoint='/api/v3/member-notifications'
const links:Record<string,string>={upgrade:'Upgrade to Reseller',purchases:'My Purchases',wallet:'My Wallet',referrals:'My Referrals',verification:'Verification',settings:'Settings',progress:'My Dashboard'}
const date=new Intl.DateTimeFormat('en-PH',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Manila'})
const btn='rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold disabled:opacity-40'

export function useMemberAlerts(enabled:boolean,inbox:boolean){
  const [page,go]=useState(1)
  const [unread,filter]=useState(false)
  const [result,setResult]=useState<{url:string;data:Feed}>()
  const [failed,setFailed]=useState(false)
  const [busy,setBusy]=useState(false)
  const [attempt,retry]=useState(0)
  const [toast,show]=useState<Notice>()
  const latest=useRef<string|undefined>(undefined)
  const url=endpoint+'?page='+(inbox?page:1)+'&unread='+(inbox&&unread)
  useEffect(()=>{
    if(!inbox){go(1);filter(false)}
    else show(undefined)
  },[inbox])
  useEffect(()=>{
    if(!toast)return
    const timer=setTimeout(()=>show(undefined),7000)
    return ()=>clearTimeout(timer)
  },[toast])
  useEffect(()=>{
    if(!enabled)return
    const ctrl=new AbortController()
    let pending=false
    async function refresh(){
      if(document.hidden||pending)return
      pending=true
      try{
        const res=await fetch(url,{cache:'no-store',signal:ctrl.signal})
        if(!res.ok)throw Error()
        const data:Feed=await res.json()
        if(ctrl.signal.aborted)return
        if(!inbox){
          const first=data.rows[0]
          if(first&&!first.seen&&latest.current!==undefined&&first.id!==latest.current)show(first)
          latest.current=first?.id??''
        }else if(!unread&&page===1)latest.current=data.rows[0]?.id??''
        if(inbox&&page>1&&!data.rows.length)go(Math.max(1,Math.ceil(data.total/10)))
        setResult({url,data});setFailed(false)
      }catch{if(!ctrl.signal.aborted)setFailed(true)}
      finally{pending=false}
    }
    void refresh()
    const timer=setInterval(refresh,30000)
    document.addEventListener('visibilitychange',refresh)
    return ()=>{ctrl.abort();clearInterval(timer);document.removeEventListener('visibilitychange',refresh)}
  },[url,enabled,attempt,inbox,page,unread])
  async function mark(row?:Notice,navigate=false){
    if(busy)return
    setBusy(true)
    try{
      if(!row?.seen){
        const r=await fetch(endpoint,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(row?{id:row.id}:{all:true})})
        if(!r.ok)throw Error()
      }
      if(!row)go(1)
      retry(n=>n+1)
      if(navigate&&row&&links[row.target])location.hash=row.target
    }catch{setFailed(true)}
    finally{setBusy(false)}
  }
  return {count:result?.data.unread,feed:result?.url===url?result.data:undefined,failed,busy,mark,toast,page,go,unread,
    select:(only:boolean)=>{go(1);filter(only)},refresh:()=>retry(n=>n+1)}
}

type Alerts=ReturnType<typeof useMemberAlerts>

export function MemberBell({alerts:a,close}:{alerts:Alerts;close:()=>void}){
  const label=a.failed?'Notifications unavailable':a.count===undefined?'Notifications':a.count+' unread notifications'
  return <>
    <a href="/dashboard/reseller#notifications" onClick={close} aria-label={label} title={label} className="relative grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white/10 hover:bg-white/20">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M18 9a6 6 0 0 0-12 0c0 6-3 6-3 8h18c0-2-3-2-3-8M10 21h4"/>
      </svg>
      {(a.failed||!!a.count)&&<span className="absolute -right-1 -top-1 min-w-4 rounded-full bg-red-600 px-1 text-center text-[10px] font-bold leading-4">{a.failed?'!':(a.count??0)>99?'99+':a.count}</span>}
    </a>
    <div role="status" className="fixed right-3 top-20 z-50 w-[min(22rem,92vw)]">
      {a.toast&&<a href="/dashboard/reseller#notifications" onClick={close} className="block rounded-xl border border-slate-200 bg-white p-4 text-[#0d2046] shadow-xl">
        <strong>{a.toast.title}</strong><p className="mt-1 break-words">{a.toast.message}</p></a>}
    </div>
  </>
}

export function MemberInbox({alerts:a}:{alerts:Alerts}){
  const pages=Math.ceil((a.feed?.total??0)/10)
  return <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
    <div className="flex flex-wrap items-center justify-between gap-3 p-4">
      <div className="flex rounded-xl bg-slate-100 p-1 text-sm font-semibold">
        {[false,true].map(only=><button key={String(only)} aria-pressed={a.unread===only} className="rounded-lg px-4 py-2 aria-pressed:bg-[#0d2046] aria-pressed:text-white" onClick={()=>a.select(only)}>{only?'Unread ('+(a.count??'…')+')':'All'}</button>)}
      </div>
      <button className={btn} disabled={a.busy||!a.count} onClick={()=>void a.mark()}>Mark all as read</button>
    </div>
    {a.failed&&<p role="alert" className="p-4">Could not update notifications. <button className={btn} onClick={a.refresh}>Refresh</button></p>}
    {!a.feed&&!a.failed&&<p className="p-5">Loading notifications…</p>}
    {a.feed&&!a.feed.total&&<p className="p-6 text-center text-slate-600">{a.unread?'You’re all caught up.':'No notifications yet.'}</p>}
    {a.feed?.rows.map(n=><article className={'border-t border-slate-200 p-5 '+(n.seen?'':'bg-blue-50')} key={n.id}>
      <div className="flex flex-wrap items-center justify-between gap-1">
        <h2 className="font-bold">{!n.seen&&<span aria-label="Unread" className="mr-2 text-blue-600">●</span>}{n.title}</h2>
        <time className="text-xs text-slate-600" dateTime={n.stamp}>{date.format(new Date(n.stamp))} PHT</time>
      </div>
      <p className="my-2 break-words text-sm">{n.message}</p>
      <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm font-semibold">
        <button className="py-1 text-blue-800" disabled={a.busy} onClick={()=>void a.mark(n,true)}>{links[n.target]} →</button>
        {!n.seen&&<button className="py-1 text-slate-600" disabled={a.busy} onClick={()=>void a.mark(n)}>Mark as read</button>}
      </div>
    </article>)}
    {pages>1&&<nav aria-label="Notification pages" className="flex items-center justify-center gap-3 p-4 text-sm">
      <button className={btn} disabled={a.page<=1} onClick={()=>a.go(a.page-1)}>Previous</button>
      {a.page} / {pages}
      <button className={btn} disabled={a.page>=pages} onClick={()=>a.go(a.page+1)}>Next</button>
    </nav>}
  </section>
}
