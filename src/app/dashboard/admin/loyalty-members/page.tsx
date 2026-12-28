'use client'

import MemberDetails from '../MemberDetails'
import Approval from '../MembershipApproval'
import {useEffect,useState} from 'react'

type Member = {
  member_id:string;full_name:string;username:string;created_at:string
  sponsor:string|null;bottles:number;status:string;eligible:boolean
}
type Directory = {canUpgrade:boolean;minimum:number;total:number;unlocked:number;matches:number;size:number;members:Member[]}

export default function LoyaltyMembers(){
  const [profile,show]=useState<Member>()
  const [selected,select]=useState<Member|null>(null)
  const [notice,notify]=useState('')
  const [search,setSearch]=useState('')
  const [page,setPage]=useState(1)
  const [refresh,reload]=useState(0)
  const [data,setData]=useState<Directory>()
  const [error,fail]=useState(false)
  const [loading,wait]=useState(true)
  useEffect(()=>{
    const controller=new AbortController()
    wait(true)
    fail(false)
    const timer=setTimeout(async()=>{
      try{
        const params=new URLSearchParams({search,page:String(page)})
        const res=await fetch('/api/admin/loyalty-members?'+params,{signal:controller.signal,cache:'no-store'})
        if(!res.ok)throw new Error()
        const result=await res.json()
        if(!controller.signal.aborted)setData(result)
      }catch{if(!controller.signal.aborted)fail(true)}
      finally{if(!controller.signal.aborted)wait(false)}
    },200)
    return ()=>{clearTimeout(timer);controller.abort()}
  },[search,page,refresh])
  const pages=data?Math.max(1,Math.ceil(data.matches/data.size)):1
  const button='rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold hover:bg-slate-50 disabled:opacity-40'
  return <div className="mx-auto max-w-6xl space-y-5 text-[#102449]">
    <header className="flex items-center justify-between gap-3">
      <div><h1 className="text-xl font-bold">Loyalty Members</h1>
      <p className="mt-1 text-sm text-slate-600">Registered members stay here until approved for a business tier.</p></div>
      <button className={button} onClick={()=>reload(v=>v+1)}>Refresh</button>
    </header>
    <div className="grid gap-3 sm:grid-cols-3">
      {['Total members','Registered · 0–4 bottles','Loyalty price unlocked'].map((label,i)=>
        <div key={label} className={'rounded-2xl p-5 shadow-sm '+['bg-[#102449] text-white','bg-amber-100 text-amber-950','bg-emerald-100 text-emerald-950'][i]}>
          <p className="text-xs font-semibold">{label}</p>
          <p className="mt-2 text-2xl font-bold">{data&&!error?[data.total,data.total-data.unlocked,data.unlocked][i].toLocaleString():'—'}</p>
        </div>)}
    </div>
    {notice&&<p role="status" className="rounded-xl bg-emerald-100 p-4 text-emerald-950">{notice} <a className="underline" href="/dashboard/admin/resellers">View Resellers</a></p>}
    {profile&&<MemberDetails member={profile} owner={!!data?.canUpgrade} close={()=>show(undefined)}/>}
    {selected&&data&&<Approval member={selected} minimum={data.minimum} close={()=>select(null)} done={()=>{
      notify('@'+selected.username+' is now a reseller. Refresh the member dashboard to see the change.')
      select(null)
      wait(true)
      if(page>1&&data.members.length===1)setPage(page-1)
      reload(v=>v+1)
    }}/>}
    <section className="overflow-hidden rounded-2xl bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 p-4">
        <input type="search" aria-label="Search members" placeholder="Name, username, member ID or sponsor" value={search}
          onChange={e=>{setSearch(e.target.value);setPage(1)}} className="w-full rounded-xl border border-slate-300 px-3 py-3 text-sm sm:max-w-sm"/>
        <span className="text-xs text-slate-600">₱219 per bottle starting with bottle 6</span>
      </div>
      {loading||error||!data?.members.length?<p role="status" className="p-8 text-center text-sm">{loading?'Loading members…':error?'Could not load members. Please refresh.':'No members found.'}</p>:
      <div className="overflow-x-auto">
        <table className="w-full whitespace-nowrap text-left text-sm">
          <thead className="bg-slate-50 text-xs text-slate-600"><tr>{['Member','Direct sponsor','Registered (PHT)','Verified bottles','Next bottle','Account'].map(h=><th key={h} className="p-4">{h}</th>)}</tr></thead>
          <tbody>{data.members.map(m=><tr key={m.member_id} onClick={()=>show(m)} className="cursor-pointer border-t border-slate-100 hover:bg-blue-50">
            <td className="p-4"><button aria-haspopup="dialog" className="block font-bold text-blue-900 underline decoration-blue-200 underline-offset-4" onClick={e=>{e.stopPropagation();show(m)}}>{m.full_name} ↗</button><div className="text-xs text-slate-600">@{m.username} · {m.member_id}</div>
              {data.canUpgrade&&data.minimum&&(m.eligible?<button className="mt-2 rounded-lg bg-[#102449] px-3 py-2 text-xs font-semibold text-white" onClick={e=>{e.stopPropagation();select(m)}}>Upgrade to reseller</button>
                :<p className="mt-1 text-xs text-slate-600">Upgrade unavailable · Check account status, receipts and upgrade requests</p>)}
            </td>
            <td className="p-4">{m.sponsor?'@'+m.sponsor:'—'}</td>
            <td className="p-4">{new Date(m.created_at).toLocaleDateString('en-PH',{dateStyle:'medium',timeZone:'Asia/Manila'})}</td>
            <td className="p-4">{m.bottles<5?m.bottles+' / 5':m.bottles+' · Unlocked'}</td>
            <td className="p-4 font-semibold">{m.bottles>=5?'₱219':'₱249'}</td>
            <td className="p-4 capitalize">{m.status}</td>
          </tr>)}</tbody>
        </table>
      </div>}
      {data&&!error&&<footer className="flex items-center justify-between gap-2 border-t border-slate-100 p-4 text-xs">
        <button className={button} disabled={loading||page===1} onClick={()=>setPage(page-1)}>Previous</button>
        <span>{data.matches} results · Page {page} of {pages}</span>
        <button className={button} disabled={loading||page>=pages} onClick={()=>setPage(page+1)}>Next</button>
      </footer>}
    </section>
  </div>
}
