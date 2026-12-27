'use client'
import {useEffect,useRef,useState} from 'react'

type Profile={
 username:string;full_name:string;member_id?:string;created_at?:string;status?:string
 sponsor?:string|null;bottles?:number;tier?:string;email?:string;mobile?:string
 email_verified?:boolean;kyc?:string;submitted_at?:string;reviewed_at?:string;doc_type?:string
}
function date(value?:string){
 return value?new Date(value).toLocaleString('en-PH',{timeZone:'Asia/Manila',dateStyle:'medium',timeStyle:'short'})+' PHT':'—'
}
export default function MemberDetails({member,owner,close}:{member:Profile;owner:boolean;close:()=>void}){
 const modal=useRef<HTMLDialogElement>(null)
 const [details,setDetails]=useState<Profile>()
 const [error,fail]=useState(false)
 useEffect(()=>{
   modal.current?.showModal()
   if(!owner)return
   const controller=new AbortController()
   fetch('/api/admin/member-kyc',{method:'POST',cache:'no-store',signal:controller.signal,
     headers:{'Content-Type':'application/json'},body:JSON.stringify({step:'profile',username:member.username})})
     .then(async res=>{
       if(!res.ok)throw Error()
       const profile=await res.json()
       if(profile.username!==member.username)throw Error()
       setDetails(profile)
     }).catch(()=>{if(!controller.signal.aborted)fail(true)})
   return ()=>controller.abort()
 },[member.username,owner])
 const m=details??member
 const verified=m.kyc==='approved'
 const state=verified?'Verified':m.kyc==='submitted'?'Pending review':m.kyc==='retry'?'New photos needed':'Not submitted'
 const fields=[
   ['Member ID',m.member_id],['Account status',m.status],['Registered',date(m.created_at)],['Direct sponsor',m.sponsor?'@'+m.sponsor:'—'],
   ['Verified bottles',m.bottles],['Membership',m.tier||(Number(m.bottles)>=5?'Loyalty member':'Registered member')],
   ...(details?[['Email',m.email],['Mobile',m.mobile],['Email status',m.email_verified?'Verified':'Unverified'],['ID type',m.doc_type],
     ['KYC submitted',date(m.submitted_at)],['KYC reviewed',date(m.reviewed_at)]]:[])
 ]
 return <dialog ref={modal} onClose={close} aria-labelledby="member-name"
   className="fixed inset-0 m-auto max-h-[90dvh] w-[94vw] max-w-2xl overflow-y-auto rounded-3xl text-[#0d2046] shadow-2xl backdrop:bg-slate-950/65">
   <header className="sticky top-0 flex items-center justify-between gap-3 bg-[#0d2046] p-5 text-white">
     <div className="min-w-0"><p className="text-xs font-bold uppercase tracking-widest text-amber-300">Member details</p>
       <h2 id="member-name" className="mt-1 break-words text-xl font-bold">{m.full_name}</h2>
       <p className="break-all text-sm text-slate-200">@{m.username}</p></div>
     <button aria-label="Close details" className="size-10 shrink-0 rounded-full bg-white/10 text-2xl" onClick={()=>modal.current?.close()}>×</button>
   </header>
   <div className="space-y-4 p-5">
     {owner&&<p role="status" className={'rounded-xl px-4 py-3 text-sm font-bold '+(verified?'bg-emerald-50 text-emerald-900':'bg-slate-100')}>
       {details?'KYC · '+state:error?'Unable to load member details. Close and try again.':'Loading details…'}
     </p>}
     {(!owner||details)&&<dl className="grid gap-4 text-sm sm:grid-cols-2">
       {fields.map(([label,value])=><div className="min-w-0 border-b border-slate-100 pb-2" key={label}>
         <dt className="text-xs text-slate-500">{label}</dt><dd className="mt-1 break-words font-semibold">{value??'—'}</dd>
       </div>)}
     </dl>}
   </div>
 </dialog>
}
