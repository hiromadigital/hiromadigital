'use client'
import SupportRequestForm from '../components/support/SupportRequestForm'
import {useEffect,useState} from 'react'

type Mode='support'|'password'|'email'|'reset'|'sent'|'done'
const titles={support:'Account recovery',password:'Forgot password?',email:'Forgot email?',reset:'Choose a new password',sent:'Check your inbox',done:'Password updated'}
const field='mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-base font-normal focus:outline-2 focus:outline-blue-800'
const help='text-sm font-medium text-blue-800 hover:underline'

export default function UsernameHelp(){
 const [mode,change]=useState<Mode|null>(null)
 const [identifier,setIdentifier]=useState('')
 const [ticket,save]=useState('')
 const [busy,wait]=useState(false)
 const [error,fail]=useState('')
 const [pendingSession,setPendingSession]=useState(false)
 useEffect(()=>{
   if(mode!=='password')return
   const controller=new AbortController()
   fetch('/api/auth/me',{cache:'no-store',signal:controller.signal})
     .then(async res=>res.ok?(await res.json()).user?.activation?.v3?.emailVerified===false:false)
     .then(pending=>{if(!controller.signal.aborted)setPendingSession(pending)})
     .catch(()=>{})
   return ()=>controller.abort()
 },[mode])
 const [delay,setDelay]=useState(0)
 useEffect(()=>{
   if(!delay)return
   const timer=setTimeout(()=>setDelay(delay-1),1000)
   return ()=>clearTimeout(timer)
 },[delay])
 function open(next:Mode|null){
   fail('')
   change(next)
 }
 async function request(form:FormData,resend=false){
   if(busy)return
   const values=Object.fromEntries(form)
   if(resend)values.identifier=identifier
   if(mode==='reset'&&values.password!==values.confirm){fail('Passwords do not match.');return}
   delete values.confirm
   wait(true)
   fail('')
   try{
     const step=resend?'request':mode==='reset'?'reset':mode==='email'?'remind':'request'
     const res=await fetch('/api/auth/member-recovery',{
       method:'POST',credentials:'omit',headers:{'Content-Type':'application/json'},
       body:JSON.stringify({...values,step,ticket:step==='reset'?ticket:undefined})
     })
     const data=await res.json()
     if(!res.ok||!data.ok){fail(data.error||'Please try again later.');return}
     if(mode==='password'||resend){setIdentifier(String(values.identifier));save(data.ticket);setDelay(65);open('reset')}
     else open(mode==='reset'?'done':'sent')
   }catch{fail('Could not connect. Please try again.')}
   finally{wait(false)}
 }
 return <>
   <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
     {(['password','email'] as const).map(key=><button key={key} type="button" className={help} onClick={()=>open(key)}>{titles[key]}</button>)}
   </div>
   {mode&&<dialog ref={el=>{if(el&&!el.open)el.showModal()}} onCancel={e=>{if(busy)e.preventDefault()}} onClose={()=>open(null)}
      aria-labelledby="help-title" className="m-auto max-h-[90dvh] w-[92%] max-w-md overflow-y-auto rounded-3xl bg-white p-0 text-left text-[#0D1B3E] shadow-xl backdrop:bg-slate-950/60">
     <header className="bg-[#0D1B3E] px-6 py-5"><p className="text-xs font-semibold tracking-widest text-amber-300">HIROMA DIGITAL</p>
       <h2 id="help-title" className="mt-1 text-xl font-bold text-white">{titles[mode]}</h2></header>
     <div className="space-y-4 p-6 text-sm">
       {mode==='support'?<>
         <p>Support will check your identity before helping you reset your password. Your contact email does not replace the email on your account.</p>
         <p className="font-semibold">Never send a password, PIN or one-time code.</p>
         <SupportRequestForm mode="recovery"/>
       </>:mode==='sent'?<p role="status">If your details match a verified account, we’ll email your username to the address on file. Check your inboxes and spam folders. You can sign in with your username.</p>:
       mode==='done'?<p role="status">Sign in with your new password. Previous sessions and passkeys have been revoked. You can set up a new passkey in Settings.</p>:
       <form key={mode+ticket} onSubmit={e=>{e.preventDefault();void request(new FormData(e.currentTarget))}} className="space-y-4">
         {mode==='password'?<>
           {pendingSession&&<div className="rounded-xl bg-amber-50 p-3 text-amber-950">
             <p>The account signed in on this device still needs email verification. No reset code can be sent to it yet.</p>
             <a className="mt-2 block font-semibold underline" href="/dashboard/reseller#verification">Verify email on this account</a>
           </div>}
           <p>Enter your username or verified email to request a one-time password reset code.</p>
           <label className="block font-semibold">Username or email<input className={field} name="identifier" defaultValue={identifier} required maxLength={254} autoComplete="username" autoCapitalize="none"/></label>
         </>:mode==='email'?<>
           <p>If you remember your username, you can sign in with it. Otherwise, enter your registration details to send a reminder to your verified inbox.</p>
           <div className="grid grid-cols-2 gap-3">
             <label className="font-semibold">First name<input className={field} name="first" required maxLength={100} autoComplete="given-name"/></label>
             <label className="font-semibold">Last name<input className={field} name="last" required maxLength={100} autoComplete="family-name"/></label>
           </div>
           <label className="block font-semibold">Date of birth<input type="date" className={field} name="birthday" required autoComplete="bday"/></label>
           <label className="block font-semibold">Registered mobile number<input type="tel" placeholder="09XX XXX XXXX" className={field} name="mobile" required autoComplete="tel" maxLength={24}/></label>
         </>:<>
           <p>If your account matches, look for “Reset your HIROMA Digital password” in your verified inbox or Spam. Use the latest code within 10 minutes. Never share it.</p>
           <p className="text-sm">No email? Check the username or email you entered. If you never verified your email or use an older reseller account, request help from Support below.</p>
           <label className="block font-semibold">8-digit email code<input className={field} name="code" required inputMode="numeric" autoComplete="one-time-code" maxLength={8} pattern="[0-9]{8}"/></label>
           <label className="block font-semibold">New password<input className={field} type="password" name="password" required minLength={10} maxLength={72} placeholder="At least 10 characters" autoComplete="new-password"/></label>
           <label className="block font-semibold">Confirm password<input className={field} type="password" name="confirm" required minLength={10} maxLength={72} autoComplete="new-password"/></label>
           <p className="text-xs">Resetting your password signs you out of other sessions and removes existing passkeys.</p>
         </>}
         {error&&<p role="alert" className="text-red-700">{error}</p>}
         <button disabled={busy||(mode==='password'&&delay>0)} className="w-full rounded-xl bg-[#ebcb77] p-3 font-bold disabled:opacity-60">
           {busy?'Please wait…':mode==='password'?delay?'Try again in '+delay+'s':'Send email code':mode==='email'?'Send reminder':'Reset password'}
         </button>
         {mode==='reset'&&<button type="button" disabled={busy||delay>0} className={help} onClick={()=>void request(new FormData(),true)}>{delay?'Resend code in '+delay+'s':'Resend code'}</button>}
         {mode==='reset'&&<button type="button" disabled={busy} className={help} onClick={()=>open('password')}>Change username or email</button>}
       </form>}
       {mode!=='done'&&<strong className="block text-xs text-amber-900">Creating a second account is strictly prohibited.</strong>}
       {mode!=='support'&&mode!=='done'&&<div className="rounded-xl bg-slate-100 p-3 text-xs leading-relaxed">{!(pendingSession&&mode==='password')&&<p>Still signed in with an unverified email? <a href="/dashboard/reseller#verification" className="font-semibold text-blue-900 underline">Verify your email</a> first, then request a reset code.</p>}
         <p className="mt-2">For older reseller accounts, shared emails or lost access, request an identity check.</p>
         <button type="button" disabled={busy} className="mt-2 block w-full rounded-lg border border-blue-800 bg-white p-2 text-sm font-semibold text-blue-900" onClick={()=>open('support')}>Request help from Support</button></div>}
       <button type="button" disabled={busy} className="w-full font-semibold" onClick={()=>open(null)}>Back to sign in</button>
     </div>
   </dialog>}
 </>
}
