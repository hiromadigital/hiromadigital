'use client'
import {useState} from 'react'

export type ApprovalMember={member_id:string;username:string;full_name:string;sponsor:string|null;bottles:number}
export default function Approval({member,minimum,stamp,close,done}:{
  member:ApprovalMember;close:()=>void;done:()=>void
} & ({minimum:number;stamp?:never}|{minimum?:never;stamp:string})){
  const downgrade=stamp!==undefined
  const [busy,setBusy]=useState(false)
  const [error,fail]=useState('')
  async function submit(pin:string){
    if(busy)return
    setBusy(true)
    fail('')
    try{
      const {member_id,username,bottles}=member
      const response=await fetch('/api/admin/loyalty-members',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({action:downgrade?'downgrade':'upgrade',stamp,confirmed:true,member_id,username,bottles,minimum,pin})})
      const result=await response.json()
      if(response.ok&&result.ok){done();return}
      fail(result.error||'Refresh the directory to check this account.')
    }catch{fail('Connection interrupted. Refresh the directory to check the current membership.')}
    finally{setBusy(false)}
  }
  return <dialog aria-labelledby="upgrade-title" ref={d=>{if(d&&!d.open)d.showModal()}} onCancel={e=>{e.preventDefault();if(!busy)close()}}
      className="m-auto max-h-[92dvh] w-[94%] max-w-md overflow-y-auto rounded-2xl bg-white p-0 text-[#102449] shadow-xl backdrop:bg-slate-950/60">
    <header className="bg-[#102449] p-5 text-white"><p className="text-xs font-bold uppercase tracking-widest text-amber-200">Admin approval</p>
      <h2 id="upgrade-title" className="mt-1 text-xl font-bold">{downgrade?'Return to Loyalty Members?':'Upgrade to reseller?'}</h2></header>
    <form className="space-y-4 p-5 text-sm" onSubmit={e=>{e.preventDefault();const form=e.currentTarget;const pin=String(new FormData(form).get('pin'));form.reset();void submit(pin)}}>
      <div><strong className="text-lg">{member.full_name}</strong>
        <p>@{member.username} · {member.member_id}</p>
        <p className="mt-1 text-slate-600">{member.bottles} verified bottles · Sponsor {member.sponsor?'@'+member.sponsor:'unassigned'}</p></div>
      {downgrade?<div className="space-y-3">
        <p className="rounded-xl bg-slate-100 p-4 font-semibold">{member.bottles>=5?'Loyalty pricing · ₱219 per bottle':'Registered member · ₱249 per bottle until 5 verified bottles, then ₱219.'}</p>
        <p>Reseller pricing and tools will end. The same account will appear in Loyalty Members.</p>
        <p className="rounded-xl bg-amber-50 p-3 text-amber-950">The sponsor, verified bottles, wallet and past commissions stay unchanged. Future purchases follow member reward rules.</p>
      </div>:<>
      <div className="space-y-1 rounded-xl bg-slate-100 p-4">
        <p className="font-bold">New perfume prices per purchase</p>
        {minimum>1&&<p>Below {minimum} bottles · ₱219 each</p>}
        <p>{minimum}+ bottles · ₱199 each</p>
      </div>
      <p>Reseller access starts immediately, even with zero bottles. The sponsor, wallet and purchase history stay on this account.</p>
      <p className="rounded-xl bg-amber-50 p-3 text-amber-950">Future qualifying purchases use the ₱10 sponsor override instead of the ₱50 first-five reward. The loyalty-only withdrawal rule no longer applies.</p>
      </>}
      <label className="flex items-start gap-2 font-semibold">
        <input type="checkbox" required className="mt-0.5 h-4 w-4 shrink-0"/>
        <span>I confirm that @{member.username} is the correct account.</span>
      </label>
      <label className="block font-semibold">Admin Security PIN
        <input type="password" name="pin" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required autoComplete="off" placeholder="6 digits" className="mt-1 w-full rounded-lg border border-slate-300 p-3 text-base"/>
      </label>
      {error&&<p role="alert" className="text-red-800">{error}</p>}
      <div className="flex gap-3"><button type="button" disabled={busy} onClick={close} className="rounded-xl border px-4 py-3">Cancel</button>
        <button disabled={busy} className="flex-1 rounded-xl bg-[#102449] px-3 py-3 font-bold text-white">{busy?'Saving…':downgrade?'Confirm downgrade':'Confirm upgrade'}</button></div>
    </form>
  </dialog>
}
