'use client'
import {useState} from 'react'

export default function UsernameHelp(){
  const [open,setOpen]=useState(false)
  const [busy,setBusy]=useState(false)
  const [message,setMessage]=useState('')
  async function request(form:FormData){
    setBusy(true)
    try {
      const res=await fetch('/api/auth/forgot-username',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:form.get('email')})})
      if(!res.ok)throw Error()
      setMessage('If this email matches a verified member account, check your inbox and spam folder for your username. You can also sign in with your email.')
    } catch {setMessage('Unable to send a reminder. Try again later or contact support.')}
    finally {setBusy(false)}
  }
  return <>
    <button type="button" className="text-sm font-medium text-blue-800 hover:underline" onClick={()=>{setMessage('');setOpen(true)}}>Forgot username?</button>
    {open&&<dialog ref={el=>{if(el&&!el.open)el.showModal()}} onClose={()=>setOpen(false)} className="m-auto w-[90%] max-w-sm rounded-2xl p-6 text-[#0D1B3E] backdrop:bg-slate-950/60" aria-label="Username reminder">
      <h2 className="mb-4 text-xl font-bold">Forgot username?</h2>
      {message?<p role="status">{message}</p>:<form action={request} className="space-y-4">
        <label className="block text-sm">Verified email address<input className="mt-2 block w-full rounded-lg border p-3" type="email" name="email" required maxLength={254} autoComplete="email"/></label>
        <button disabled={busy} className="w-full rounded-lg bg-[#ebcb77] p-3 font-semibold">{busy?'Sending…':'Email my username'}</button>
      </form>}
      <button type="button" className="mt-4 w-full text-sm" onClick={()=>setOpen(false)}>Back to sign in</button>
    </dialog>}
  </>
}
