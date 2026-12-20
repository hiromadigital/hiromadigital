'use client'

import {useEffect,useState} from 'react'

type Member = {
  member_id:string;full_name:string;username:string;created_at:string
  sponsor:string|null;bottles:number;status:string;eligible:boolean
}
type Directory = {canUpgrade:boolean;minimum:number;total:number;unlocked:number;matches:number;size:number;members:Member[]}

export default function LoyaltyMembers(){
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
          <tbody>{data.members.map(m=><tr key={m.member_id} className="border-t border-slate-100">
            <td className="p-4"><strong>{m.full_name}</strong><div className="text-xs text-slate-600">@{m.username} · {m.member_id}</div>
              {data.canUpgrade&&data.minimum&&(m.eligible?<button className="mt-2 rounded-lg bg-[#102449] px-3 py-2 text-xs font-semibold text-white" onClick={()=>select(m)}>Upgrade to reseller</button>
                :<p className="mt-1 text-xs text-slate-600">Upgrade unavailable · Check status and open receipts</p>)}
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

function Approval({member,minimum,close,done}:{member:Member;minimum:number;close:()=>void;done:()=>void}){
  const [busy,setBusy]=useState(false)
  const [error,fail]=useState('')
  async function submit(pin:string){
    if(busy)return
    setBusy(true)
    fail('')
    try{
      const {member_id,username,bottles}=member
      const response=await fetch('/api/admin/loyalty-members',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({action:'upgrade',member_id,username,bottles,minimum,pin})})
      const result=await response.json()
      if(response.ok&&result.ok){done();return}
      fail(result.error||'Refresh the directory to check this account.')
    }catch{fail('Connection interrupted. Refresh the directory to check whether this member was upgraded.')}
    finally{setBusy(false)}
  }
  return <dialog aria-labelledby="upgrade-title" ref={d=>{if(d&&!d.open)d.showModal()}} onCancel={e=>{e.preventDefault();if(!busy)close()}}
      className="m-auto max-h-[92dvh] w-[94%] max-w-md overflow-y-auto rounded-2xl bg-white p-0 text-[#102449] shadow-xl backdrop:bg-slate-950/60">
    <header className="bg-[#102449] p-5 text-white"><p className="text-xs font-bold uppercase tracking-widest text-amber-200">Admin approval</p>
      <h2 id="upgrade-title" className="mt-1 text-xl font-bold">Upgrade to reseller?</h2></header>
    <form className="space-y-4 p-5 text-sm" onSubmit={e=>{e.preventDefault();const form=e.currentTarget;const pin=String(new FormData(form).get('pin'));form.reset();void submit(pin)}}>
      <div><strong className="text-lg">{member.full_name}</strong>
        <p>@{member.username} · {member.member_id}</p>
        <p className="mt-1 text-slate-600">{member.bottles} verified bottles · Sponsor {member.sponsor?'@'+member.sponsor:'unassigned'}</p></div>
      <div className="space-y-1 rounded-xl bg-slate-100 p-4">
        <p className="font-bold">New perfume prices per purchase</p>
        {minimum>1&&<p>Below {minimum} bottles · ₱219 each</p>}
        <p>{minimum}+ bottles · ₱199 each</p>
      </div>
      <p>Reseller access starts immediately, even with zero bottles. The sponsor, wallet and purchase history stay on this account.</p>
      <p className="rounded-xl bg-amber-50 p-3 text-amber-950">Future qualifying purchases use the ₱10 sponsor override instead of the ₱50 first-five reward. The loyalty-only withdrawal rule no longer applies.</p>
      <label className="block font-semibold">Admin Security PIN
        <input type="password" name="pin" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required autoComplete="off" placeholder="6 digits" className="mt-1 w-full rounded-lg border border-slate-300 p-3 text-base"/>
      </label>
      {error&&<p role="alert" className="text-red-800">{error}</p>}
      <div className="flex gap-3"><button type="button" disabled={busy} onClick={close} className="rounded-xl border px-4 py-3">Cancel</button>
        <button disabled={busy} className="flex-1 rounded-xl bg-[#102449] px-3 py-3 font-bold text-white">{busy?'Upgrading…':'Confirm upgrade'}</button></div>
    </form>
  </dialog>
}
