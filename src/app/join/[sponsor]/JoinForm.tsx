'use client'
import {useState,useEffect} from 'react'
import {IDENTITY_DOCUMENT_TYPES} from '@/app/lib/identityDocumentInput'
import {usernameBase} from '@/app/lib/v3JoinRules'

const fields=[
  ['first','First name'],['middle','Middle name (optional)'],['last','Last name'],['suffix','Suffix (optional)'],
  ['birthday','Date of birth','date'],['birthplace','Birthplace'],['documentType','ID type'],['document','ID number'],
  ['mobile','Mobile number','tel'],['email','Email address','email'],['password','Create password','password'],
  ['confirm','Confirm password','password']
]
export default function JoinForm({sponsor}:{sponsor:string}) {
  const [form,setForm]=useState<Record<string,string>>({})
  const [id,setId]=useState('')
  const [code,setCode]=useState('')
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const [localInbox,setLocalInbox]=useState(false)
  const [wait,setWait]=useState(0)
  useEffect(()=>{
    if(wait<=0)return
    const timer=setTimeout(()=>setWait(wait-1),1000)
    return ()=>clearTimeout(timer)
  },[wait])
  async function submit(resend=false){

    if(busy)return
    setBusy(true);setError('')
    try{
      const response=await fetch('/api/auth/join/'+encodeURIComponent(sponsor),{method:'POST',
        headers:{'Content-Type':'application/json'},body:JSON.stringify({...form,step:id&&!resend?'verify':'request',id,code})})
      const data=await response.json()
      if(!response.ok) setError(data.error)
      else if(data.id){setId(data.id);setLocalInbox(data.localInbox);setWait(60);setCode("")}
      else {window.location.replace('/dashboard/reseller');return}
    }catch{setError('Unable to connect. Please try again.')}
    setBusy(false)
  }
  return <form onSubmit={e=>{e.preventDefault();void submit()}} className="space-y-4">
    <h1 className="text-2xl font-bold">{id?'Verify your email':'Create your free account'}</h1>
    <p className="text-sm">Sponsored by <strong>@{sponsor}</strong> · No purchase or PIN required</p>
    <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-900">Your sponsor is permanent. Check the username above before continuing. We use your ID number to check for duplicate accounts.</p>
    {id ? <>
      <p>Enter the six-digit code for {form.email}. It expires in 10 minutes.</p>
      {localInbox&&<a className="block text-blue-700 underline" href="http://127.0.0.1:18025" target="_blank" rel="noreferrer">Open local test inbox</a>}
      <label className="block">Email code<input autoComplete="one-time-code" inputMode="numeric" required pattern="[0-9]{6}" maxLength={6} value={code}
        onChange={e=>setCode(e.target.value)} className="mt-1 block w-full rounded-lg border p-3"/></label>
      <button type="button" className="block text-blue-800 disabled:text-slate-500" disabled={busy||wait>0} onClick={()=>void submit(true)}>{wait?'Resend code in '+wait+'s':'Resend code'}</button>
      <button type="button" disabled={busy} onClick={()=>{setId('');setCode('');setError('')}}>Edit details</button>
    </>:<>
      <div className="grid gap-3 sm:grid-cols-2">{fields.map(([key,label,type])=>
        <label key={key} className={'text-xs font-medium '+(key==='email'?'sm:col-span-2':'')}>{label}
          {key==='documentType'?<select required disabled={busy} className="mt-1 block w-full rounded-lg border p-2.5 text-sm" value={form.documentType||''} onChange={e=>setForm({...form,documentType:e.target.value})}>
            <option value="">Select ID type</option>{IDENTITY_DOCUMENT_TYPES.map(t=><option key={t}>{t}</option>)}
          </select>:<input required={!['middle','suffix'].includes(key)} type={type||'text'} disabled={busy}
            autoComplete={type==='password'?'new-password':'off'} minLength={type==='password'?10:undefined}
            value={form[key]||''} onChange={e=>setForm({...form,[key]:e.target.value})}
            className="mt-1 block w-full rounded-lg border border-slate-300 bg-slate-50 p-2.5 text-sm"/>}
        </label>)}</div>
      <p className="text-xs">Use at least 10 characters. Suggested username <b>{usernameBase(form.first||'',form.middle||'',form.last||'')||'—'}</b>. A number is added only if taken.</p>
    </>}
    {error&&<p role="alert" className="text-sm text-red-700">{error}</p>}
    <button disabled={busy} className="w-full rounded-xl bg-[#ebcb77] p-3 font-semibold">{busy?'Please wait…':id?'Verify & open my dashboard':'Send email code'}</button>
  </form>
}
