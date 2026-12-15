'use client'
import {useState,useEffect} from 'react'
import {IDENTITY_DOCUMENT_TYPES} from '@/app/lib/identityDocumentInput'
import UsernameBadge from '@/app/components/UsernameBadge'
import {usernameBase,validJoinEmail} from '@/app/lib/v3JoinRules'

const fields=[
  ['first','First name'],['middle','Middle name (optional)'],['last','Last name'],['suffix','Suffix (optional)'],
  ['birthday','Date of birth','date'],['birthplace','Birthplace'],['documentType','ID type'],['document','ID number'],
  ['mobile','Mobile number','tel'],['email','Email address','email'],['password','Create password','password'],
  ['confirm','Confirm password','password']
]
export default function JoinForm({sponsor}:{sponsor:string}) {
  const [created,setCreated]=useState('')
  const [form,setForm]=useState<Record<string,string>>({})
  const [id,setId]=useState('')
  const [code,setCode]=useState('')
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const [localInbox,setLocalInbox]=useState(false)
  const [taken,setTaken]=useState('')
  const email=(form.email||'').trim().toLowerCase()
  const duplicate=!!email && taken===email
  useEffect(()=>{
    if(id||created||!validJoinEmail(email))return
    const controller=new AbortController()
    const timer=setTimeout(async()=>{
      try{
        const response=await fetch('/api/auth/join/'+encodeURIComponent(sponsor),{
          method:'POST',headers:{'Content-Type':'application/json'},signal:controller.signal,
          body:JSON.stringify({step:'check-email',email})
        })
        if(!controller.signal.aborted && response.status===409)setTaken(email)
      }catch{ /* Register checks again before issuing a code. */ }
    },550)
    return ()=>{clearTimeout(timer);controller.abort()}
  },[email,sponsor,id,created])
  const [wait,setWait]=useState(0)
  useEffect(()=>{
    if(wait<=0)return
    const timer=setTimeout(()=>setWait(wait-1),1000)
    return ()=>clearTimeout(timer)
  },[wait])
  async function submit(resend=false){

    if(busy||(!id&&duplicate))return
    setBusy(true);setError('')
    try{
      const response=await fetch('/api/auth/join/'+encodeURIComponent(sponsor),{method:'POST',
        headers:{'Content-Type':'application/json'},body:JSON.stringify({...form,step:id&&!resend?'verify':'request',id,code})})
      const data=await response.json()
      if(!response.ok && data.field==='email'){setTaken(email);setId('');setCode('')}
      else if(!response.ok) setError(data.error)
      else if(data.id){setId(data.id);setLocalInbox(data.localInbox);setWait(60);setCode("")}
      else if(data.username){setCreated(data.username);setForm({});setCode('')}
    }catch{setError('Unable to connect. Please try again.')}
    setBusy(false)
  }
  if(created)return <dialog open aria-labelledby="success" className="static w-full space-y-5 text-center text-[#0d2046]">
    <h1 id="success" className="text-2xl font-bold">Welcome to HIROMA!</h1>
    <p>Your account is ready. Save your username for next time.</p>
    <UsernameBadge username={created}/>
    <p className="text-sm">You can also sign in with your verified email address.</p>
    <button autoFocus onClick={()=>window.location.replace('/dashboard/reseller')} className="w-full rounded-xl bg-[#ebcb77] p-3 font-semibold">Continue to dashboard</button>
  </dialog>
  return <form onSubmit={e=>{e.preventDefault();void submit()}} className="space-y-4">
    {id ? <>
      <header className="space-y-3 text-center">
        <div className="mx-auto grid size-14 place-items-center rounded-2xl bg-[#f0f2f8]">
          <svg aria-hidden="true" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><rect x="2" y="5" width="20" height="14" rx="3"/><path d="m3 7 9 6 9-6"/></svg>
        </div>
        <h1 className="text-2xl font-bold">Verify your email</h1>
        <p className="text-sm text-slate-600">Enter the 6-digit code we sent to <strong className="block break-all text-[#0d2046]">{form.email}</strong></p>
      </header>
      {localInbox&&<a className="block text-blue-700 underline" href="http://127.0.0.1:18025" target="_blank" rel="noreferrer">Open local test inbox</a>}
      <label className="block text-center text-sm">Verification code<input autoFocus autoComplete="one-time-code" inputMode="numeric" required pattern="[0-9]{6}" maxLength={6} value={code}
        onChange={e=>setCode(e.target.value.replace(/\D/g,''))} className="mt-2 block w-full rounded-xl border border-slate-300 bg-slate-50 py-3 pl-[0.4em] text-center text-2xl font-semibold tracking-[0.4em]"/></label>
      <p className="text-center text-xs text-slate-500">The code expires in 10 minutes.</p>
    </>:<>
      <header className="space-y-1">
        <h1 className="text-2xl font-bold">Create your free account</h1>
        <p className="text-sm text-slate-600">Sponsored by <strong className="text-[#0d2046]">@{sponsor}</strong></p>
      </header>
      <div className="grid gap-3 sm:grid-cols-2">{fields.map(([key,label,type])=>
        <label key={key} className={'text-xs font-medium '+(key==='email'?'sm:col-span-2':'')}>{label}
          {key==='documentType'?<select required disabled={busy} className="mt-1 block w-full rounded-lg border p-2.5 text-sm" value={form.documentType||''} onChange={e=>setForm({...form,documentType:e.target.value})}>
            <option value="">Select ID type</option>{IDENTITY_DOCUMENT_TYPES.map(t=><option key={t}>{t}</option>)}
          </select>:<input required={!['middle','suffix'].includes(key)} type={type||'text'} disabled={busy}
            autoComplete={type==='password'?'new-password':'off'} minLength={type==='password'?10:undefined}
            aria-invalid={key==='email'&&duplicate} aria-describedby={key==='email'&&duplicate?'email-error':undefined}
            value={form[key]||''} onChange={e=>{setError('');setForm({...form,[key]:e.target.value})}}
            className="mt-1 block w-full rounded-lg border border-slate-300 bg-slate-50 p-2.5 text-sm aria-invalid:border-red-500"/>}
          {key==='email'&&duplicate&&<span id="email-error" role="alert" className="mt-1 block text-sm text-red-700">Email is already in use. <a className="font-semibold underline" href="/login/member">Sign in</a></span>}
        </label>)}</div>
      <p className="text-xs">Use at least 10 characters. Suggested username <b>{usernameBase(form.first||'',form.middle||'',form.last||'')||'—'}</b>. A number is added only if taken.</p>
    </>}
    {error&&<p role="alert" className="text-sm text-red-700">{error}</p>}
    <button disabled={busy||(!id&&duplicate)} className="w-full rounded-xl bg-[#ebcb77] p-3 font-semibold disabled:opacity-50">{busy?'Please wait…':id?'Verify email':'Register'}</button>
    {id&&<button type="button" className="block w-full text-center text-sm text-blue-800 disabled:text-slate-500" disabled={busy||wait>0} onClick={()=>void submit(true)}>{wait?'Resend code in '+wait+'s':'Resend code'}</button>}
  </form>
}
