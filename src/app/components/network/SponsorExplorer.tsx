'use client'

import { useEffect, useState } from 'react'
import type { SponsorMember } from '@/app/lib/sponsorGenealogy'

type Data = {root:SponsorMember; children:SponsorMember[];page:number;hasMore:boolean}
export default function SponsorExplorer({endpoint,initialRoot=''}:{endpoint:string;initialRoot?:string}) {
  const [trail,setTrail] = useState<Array<{id:string;label:string}>>([{id:initialRoot,label:'Starting member'}])
  const [page,setPage] = useState(1)
  const [search,setSearch] = useState('')
  const [data,setData] = useState<Data|null>(null)
  const [loading,setLoading] = useState(true)
  const [error,setError] = useState('')
  const [retry,setRetry] = useState(0)
  const rootId = trail[trail.length-1].id
  useEffect(()=>{
    const controller = new AbortController()
    setLoading(true); setError(''); setData(null)
    const params = new URLSearchParams({page:String(page),search})
    if(rootId) params.set('root_user_id',rootId)
    const timer = setTimeout(()=>{
      void fetch(`${endpoint}?${params}`,{signal:controller.signal,cache:'no-store'})
        .then(async response=>{
          const body = await response.json()
          if(!response.ok) throw new Error(body.error || 'Unable to load referrer view.')
          if(!controller.signal.aborted) setData(body)
        }).catch(e=>{if(!controller.signal.aborted) setError(e instanceof Error?e.message:'Unable to load referrer view.')})
        .finally(()=>{if(!controller.signal.aborted) setLoading(false)})
    },250)
    return ()=>{clearTimeout(timer);controller.abort()}
  },[endpoint,rootId,page,search,retry])
  function open(member:SponsorMember) {
    setTrail(current=>[...current,{id:member.user_id,label:`@${member.username}`}]);setPage(1);setSearch('')
  }
  return <section className="mt-5 rounded-2xl border border-slate-200 bg-[#F7F8FC] text-[#0D1B3E]">
    <div className="border-b bg-white p-4 rounded-t-2xl">
      <h2 className="font-bold">Referrer View</h2>
      <p className="mt-1 text-sm text-slate-500">Follow who referred whom. These connections follow the recorded referrer, not left/right placement.</p>
      <nav aria-label="Referrer navigation" className="mt-3 flex flex-wrap items-center gap-2 text-xs">
        {trail.map((item,index)=><button key={`${item.id}-${index}`} type="button" disabled={index===trail.length-1} onClick={()=>{setTrail(trail.slice(0,index+1));setPage(1);setSearch('')}} className="rounded-lg border px-3 py-2 disabled:bg-slate-100">{index===0?'Starting member':item.label}{index<trail.length-1?' →':''}</button>)}
      </nav>
      <label className="mt-4 block text-xs font-semibold">Search this member’s sponsored members
        <input value={search} onChange={e=>{setSearch(e.target.value);setPage(1)}} maxLength={100} placeholder="Name, username or member ID" className="mt-1 block w-full rounded-lg border px-3 py-2.5 text-sm sm:max-w-md" />
      </label>
    </div>
    {error?<div role="alert" className="p-6 text-sm text-red-700">{error}<button type="button" className="ml-3 underline" onClick={()=>setRetry(x=>x+1)}>Try again</button></div>
      :loading?<p role="status" className="p-12 text-center text-sm text-slate-500">Loading referrer relationships…</p>
      :data?<div className="p-4 sm:p-6">
        <p className="mb-2 text-center text-xs font-semibold uppercase text-slate-500">Selected member · Level {trail.length-1} from starting member</p>
        <Member member={data.root} />
        <div aria-hidden="true" className="mx-auto h-8 w-px bg-slate-300" />
        <div className="mb-4 border-t border-slate-300 pt-3 text-center text-sm font-semibold">Referred members ({data.root.direct_referrals})</div>
        {!data.children.length?<p className="py-8 text-center text-sm text-slate-500">{search?'No matching sponsored members.':'No sponsored members recorded for this member.'}</p>
          :<div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{data.children.map(member=><Member key={member.user_id} member={member} onOpen={()=>open(member)} />)}</div>}
        <div className="mt-5 flex items-center justify-center gap-4 text-sm">
          <button type="button" disabled={page<=1} onClick={()=>setPage(p=>p-1)} className="rounded-lg border bg-white px-4 py-2 disabled:opacity-40">Previous</button>
          <span>Page {data.page}</span>
          <button type="button" disabled={!data.hasMore} onClick={()=>setPage(p=>p+1)} className="rounded-lg border bg-white px-4 py-2 disabled:opacity-40">Next</button>
        </div>
      </div>:null}
    <p className="border-t p-4 text-xs text-slate-500">Read-only view. Opening a member does not change sponsorship, placement, points or commissions. Each page shows up to 12 sponsored members.</p>
  </section>
}
function Member({member,onOpen}:{member:SponsorMember;onOpen?:()=>void}) {
  return <article className="mx-auto w-full max-w-sm rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
    <h3 className="break-words text-sm font-bold">{member.full_name}</h3>
    <p className="mt-1 break-words text-xs text-slate-500">@{member.username} · {member.member_id}</p>
    <dl className="mt-3 grid grid-cols-2 gap-3 text-xs">
      <div><dt className="text-slate-400">Status</dt><dd className="capitalize">{member.status}</dd></div>
      <div><dt className="text-slate-400">Joined</dt><dd>{new Date(member.created_at).toLocaleDateString('en-PH',{timeZone:'Asia/Manila'})}</dd></div>
      <div><dt className="text-slate-400">Package / rank</dt><dd>{member.package_name || 'No package'}{member.rank?` · ${member.rank}`:''}</dd></div>
      <div><dt className="text-slate-400">Referred members</dt><dd>{member.direct_referrals}</dd></div>
      <div><dt className="text-slate-400">Referrer</dt><dd className="break-all">{member.sponsor_username?`@${member.sponsor_username}`:'Not recorded'}</dd></div>
      <div><dt className="text-slate-400">Placement parent</dt><dd className="break-all">{member.placement_parent_username?`@${member.placement_parent_username}`:'Not recorded'}</dd></div>
    </dl>
    {onOpen&&<button type="button" onClick={onOpen} className="mt-4 w-full rounded-lg bg-[#0D1B3E] px-3 py-2.5 text-xs font-semibold text-white">View referrals of @{member.username}</button>}
  </article>
}
