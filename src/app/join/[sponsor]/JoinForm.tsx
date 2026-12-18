'use client'
import {useState,useEffect} from 'react'
import Birthday from './Birthday'
import {usernameBase,validJoinEmail} from '@/app/lib/v3JoinRules'

const fields=[
  ['first','First name'],['middle','Middle name (optional)'],['last','Last name'],['suffix','Suffix (optional)'],
  ['birthday','Date of birth','date'],
  ['mobile','Mobile number','tel'],['email','Email address','email'],['password','Create password','password'],
  ['confirm','Confirm password','password']
]
export default function JoinForm({sponsor}:{sponsor:string}) {
  const [form,setForm]=useState<Record<string,string>>({})
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const [taken,setTaken]=useState('')
  const email=(form.email||'').trim().toLowerCase()
  const duplicate=!!email && taken===email
  useEffect(()=>{
    if(!validJoinEmail(email))return
    const controller=new AbortController()
    const timer=setTimeout(async()=>{
      try{
        const response=await fetch('/api/auth/join/'+encodeURIComponent(sponsor),{
          method:'POST',headers:{'Content-Type':'application/json'},signal:controller.signal,
          body:JSON.stringify({step:'check-email',email})
        })
        if(!controller.signal.aborted && response.status===409)setTaken(email)
      }catch{ /* Register checks again before saving. */ }
    },550)
    return ()=>{clearTimeout(timer);controller.abort()}
  },[email,sponsor])
  async function submit(){
    if(busy||duplicate)return
    setBusy(true);setError('')
    try{
      const response=await fetch('/api/auth/join/'+encodeURIComponent(sponsor),{method:'POST',
        headers:{'Content-Type':'application/json'},body:JSON.stringify({...form,step:'register'})})
      const data=await response.json()
      if(!response.ok && data.field==='email'){setTaken(email)}
      else if(!response.ok) setError(data.error)
      else if(data.username){window.location.replace('/dashboard/reseller');return}
    }catch{setError('Unable to connect. Please try again.')}
    setBusy(false)
  }
  return <form onSubmit={e=>{e.preventDefault();void submit()}} className="space-y-4">
    <header className="space-y-1">
        <h1 className="text-2xl font-bold">Create your free account</h1>
        <p className="text-sm text-slate-600">Sponsored by <strong className="text-[#0d2046]">@{sponsor}</strong></p>
      </header>
      <div className="grid gap-3 sm:grid-cols-2">{fields.map(([key,label,type])=>
        <div key={key} className={'text-xs font-medium '+(key==='email'?'sm:col-span-2':'')}><label htmlFor={key}>{label}</label>
          {key==='birthday'?<Birthday disabled={busy} onChange={birthday=>setForm(old=>({...old,birthday}))}/>:<input id={key} required={!['middle','suffix'].includes(key)} type={type||'text'} disabled={busy}
            autoComplete={type==='password'?'new-password':({first:'given-name',middle:'additional-name',last:'family-name',mobile:'tel',email:'email'} as Record<string,string>)[key]||'off'} minLength={type==='password'?10:undefined}
            aria-invalid={key==='email'&&duplicate} aria-describedby={key==='email'&&duplicate?'email-error':undefined}
            value={form[key]||''} onChange={e=>{setError('');setForm({...form,[key]:e.target.value})}}
            className="mt-1 block w-full rounded-lg border border-slate-300 bg-slate-50 p-2.5 text-sm aria-invalid:border-red-500"/>}
          {key==='email'&&duplicate&&<span id="email-error" role="alert" className="mt-1 block text-sm text-red-700">Email is already in use. <a className="font-semibold underline" href="/login/member">Sign in</a></span>}
        </div>)}</div>
      <p className="text-xs">Use at least 10 characters for your password. Suggested username <b>{usernameBase(form.first||'',form.middle||'',form.last||'')||'—'}</b>. A number is added only if taken.</p>
    <p className="text-xs text-slate-600">Use your legal name as shown on your ID. Register now and sign in with your username. Complete ID and email verification in your dashboard before withdrawal.</p>
    {error&&<p role="alert" className="text-sm text-red-700">{error}</p>}
    <button disabled={busy||duplicate} className="w-full rounded-xl bg-[#ebcb77] p-3 font-semibold disabled:opacity-50">{busy?'Please wait…':'Register'}</button>
  </form>
}
