'use client'
import {useEffect,useRef,useState} from 'react'
import {IDENTITY_DOCUMENT_TYPES,normalizeIdentityDocumentNumber} from '@/app/lib/identityDocumentInput'
import {suggestId} from '@/app/lib/suggestId'

type Status={email:string;verified:boolean;full_name:string;birthday:string;state:string;locked_type:string|null}
type Worker={recognize:(image:Blob)=>Promise<{data:{text:string}}>;terminate:()=>Promise<void>}
type OCR={createWorker:(lang:string,mode:number,options:object)=>Promise<Worker>}
const url='/api/v3/verification'
const button='inline-flex items-center justify-center gap-2 transition hover:bg-blue-900 disabled:cursor-not-allowed rounded-xl bg-[#0d2046] px-5 py-3 font-semibold text-white disabled:opacity-40'
const input='mt-2 text-base text-slate-900 focus:ring-2 focus:ring-blue-400 block w-full rounded-xl border border-slate-300 bg-white p-3'
async function call(body?:FormData|object){
 const res=await fetch(url,{cache:'no-store',...(body?{method:'POST',...(body instanceof FormData?{body}:{body:JSON.stringify(body),headers:{'Content-Type':'application/json'}})}:{})})
 const result=await res.json().catch(()=>null)
 if(!res.ok||!result)throw Error(result?.error||'Verification unavailable. Try again.')
 return result
}

async function resize(file:Blob){
 const image=await createImageBitmap(file)
 const scale=Math.min(1,1500/Math.max(image.width,image.height))
 const c=document.createElement('canvas')
 c.width=image.width*scale;c.height=image.height*scale
 c.getContext('2d')!.drawImage(image,0,0,c.width,c.height)
 image.close()
 if(Math.min(c.width,c.height)<240)throw Error('Photo too small. Please retake it.')
 for(const quality of [.88,.76,.62,.5]){
   const blob=await new Promise<Blob|null>(resolve=>c.toBlob(resolve,'image/jpeg',quality))
   if(blob&&blob.size<=1100000)return blob
 }
 throw Error('Photo too large')
}

async function readId(image:Blob,type:string){
 const browser=window as Window&{Tesseract?:OCR}
 if(!browser.Tesseract)await new Promise<void>((resolve,reject)=>{
   const tag=document.createElement('script')
   tag.src='/ocr/tesseract.min.js';tag.onload=()=>resolve();tag.onerror=reject
   document.head.appendChild(tag)
 })
 const root=location.origin+'/ocr'
 const worker=await browser.Tesseract!.createWorker('eng',1,{workerPath:root+'/worker.min.js',corePath:root+'/tesseract-core-lstm.wasm.js',langPath:root,workerBlobURL:false})
 try{return suggestId(type,(await worker.recognize(image)).data.text)}
 finally{await worker.terminate()}
}

function Photo({blob,label}:{blob:Blob;label:string}){
 const [src,set]=useState('')
 useEffect(()=>{const link=URL.createObjectURL(blob);set(link);return ()=>URL.revokeObjectURL(link)},[blob])
 return src?<img src={src} alt={label} className="mx-auto max-h-56 max-w-full rounded-xl object-contain"/>:null
}

export default function Verification({onVerified}:{onVerified?:()=>void}){
 const [status,set]=useState<Status>()
 const [email,address]=useState('')
 const [ticket,issued]=useState('')
 const [code,otp]=useState('')
 const [type,choose]=useState('')
 const [number,edit]=useState('')
 const [id,front]=useState<Blob>()
 const [selfie,face]=useState<Blob>()
 const [busy,wait]=useState(false)
 const [error,fail]=useState('')
 const [hint,note]=useState('')
 const [consent,agree]=useState(false)
 const [camera,setCamera]=useState<'id'|'selfie'|null>(null)
 const [stage,stepTo]=useState(1)
 const heading=useRef<HTMLHeadingElement>(null)
 function go(next:number){
   fail('');agree(false);stepTo(next)
   requestAnimationFrame(()=>heading.current?.focus())
 }
 const generation=useRef(0)
 async function load(){
   const data:Status=await call()
   set(data);address(data.email);choose(data.locked_type||'')
   if(data.verified)onVerified?.()
 }
 useEffect(()=>{void load().catch(e=>fail(e.message));return ()=>{generation.current++}},[])
 async function run(step:string){
   if(busy)return
   wait(true);fail('')
   try{
     if(step==='submit'&&id&&selfie&&consent){
       generation.current++
       const form=new FormData()
       form.set('type',type);form.set('number',number);form.set('consent','yes')
       form.set('id',id,'front.jpg');form.set('selfie',selfie,'selfie.jpg')
       await call(form)
       front(undefined);face(undefined);edit('');agree(false);note('')
       set(prev=>prev&&{...prev,state:'submitted'});go(1);return
     }else if(step==='request'){
       const result=await call({step,email});issued(result.ticket);otp('');return
     }else if(step==='verify'){await call({step,email,ticket,code});issued('');otp('')}
     await load()
   }catch(e){fail((e as Error).message)}
   finally{wait(false)}
 }
 async function pick(file:Blob,isId:boolean){
   if(busy)return
   wait(true);fail('')
   agree(false)
   if(isId){face(undefined);front(undefined);edit('');note('');generation.current++}else face(undefined)
   try{
     const blob=await resize(file)
     if(!isId){
       if(id&&id.size===blob.size){
         const a=new Uint8Array(await id.arrayBuffer()),b=new Uint8Array(await blob.arrayBuffer())
         if(a.every((v,i)=>v===b[i])){fail('This is the ID photo. Take a separate selfie holding your ID.');return}
       }
       face(blob);return
     }
     front(blob)
     note('Reading your ID on this device. You can also type the number.')
     const token=generation.current
     const timeout=window.setTimeout(()=>{
       if(generation.current===token){generation.current++;note('Please type your ID number.')}
     },20000)
     void readId(blob,type).catch(()=>'').then(value=>{
       window.clearTimeout(timeout)
       if(generation.current!==token)return
       edit(value);note(value?'Suggested number. Check it against your ID and correct any errors.':'Please type your ID number.')
     })
   }catch{fail('Choose a clear JPG or PNG photo, at least 240 pixels on each side.')}
   finally{wait(false)}
 }
 const approved=status?.state==='approved'
 const pending=status?.state==='submitted'
 const done=approved||pending
 const current=!status?.verified?0:done?4:stage
 const valid=normalizeIdentityDocumentNumber(number).length>=4&&!/^TEST-/i.test(number.trim())
 const titles=['Verify your email','Add your photo ID','Take a selfie with your ID','Check your details']
 const title=current===4?(approved?'Identity verified':'Submitted for review'):titles[current]
 const birthday=status?.birthday?.slice(0,10)
 const birth=birthday&&/^\d{4}-\d\d-\d\d$/.test(birthday)?new Date(birthday+'T00:00:00Z').toLocaleDateString('en-US',{month:'long',day:'numeric',year:'numeric',timeZone:'UTC'}):birthday
 const outline='inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-3 font-semibold text-[#102549] hover:bg-slate-50 focus-within:ring-2'
 function picker(isId:boolean){
   const blob=isId?id:selfie
   const name=isId?'ID photo':'selfie'
   return <div className="rounded-2xl border border-dashed border-blue-200 bg-slate-50 p-4 text-center sm:p-5">
     {blob?<Photo blob={blob} label={name}/>:<Illustration card={isId}/>}
     <p className="mt-3 font-bold text-[#102549]">{blob?'Check that everything is clear':isId?'Show the front of your ID':'Hold the ID beside your face'}</p>
     <p className="mt-1 text-sm text-slate-600">{isId?'Include all four corners. Avoid glare and keep the number readable.':'Look at the camera in good light. Keep your face and the same ID fully visible.'}</p>
     <div className="mt-4 grid justify-center gap-2 sm:flex sm:flex-wrap">
       <button type="button" className={button} onClick={()=>setCamera(isId?'id':'selfie')}>
         <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M3 6h4l2-3h6l2 3h4q1 0 1 2v10q0 2-2 2H4q-2 0-2-2V8q0-2 1-2Z"/><circle cx="12" cy="13" r="4"/></svg>
         {(blob?'Retake ':'Take ')+name}
       </button>
       <label className={'cursor-pointer '+outline}>
         <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 16V3m-5 5 5-5 5 5M3 15v5h18v-5"/></svg>
         Upload {name}
         <input type="file" accept="image/*" className="sr-only" onChange={e=>{const file=e.target.files?.[0];if(file)void pick(file,isId);e.target.value=''}}/>
       </label>
     </div>
   </div>
 }
 return <section aria-busy={busy} className="overflow-hidden rounded-3xl border border-slate-200 bg-white text-sm text-[#102549] shadow-[0_10px_36px_rgba(13,32,70,.07)]">
   {camera&&<Camera isId={camera==='id'} close={()=>setCamera(null)} onPhoto={photo=>{setCamera(null);void pick(photo,camera==='id')}}/>}
   <header className="bg-gradient-to-br from-[#091938] to-[#1a416d] p-5 text-white sm:p-7">
     <div className="flex items-center gap-3">
       <svg className="shrink-0 rounded-2xl bg-white/10 p-2.5 text-[#ffdc80]" aria-hidden="true" width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round"><path d="M12 2 3.5 5v6q0 7 8.5 11 8.5-4 8.5-11V5Z"/><path d="m8 12 3 3 5-6"/></svg>
       <div><p className="text-[11px] font-bold uppercase tracking-[.16em] text-[#ffdc80]">{!status?'Hiroma Digital':current===4?approved?'Complete':'Under review':'Step '+(current+1)+' of 4'}</p>
       <h2 ref={heading} tabIndex={-1} className="mt-1 text-xl font-bold leading-tight outline-none sm:text-2xl">{status?title:'Checking verification status…'}</h2></div>
     </div>
     {status&&<ol className="mt-6 grid grid-cols-4 gap-2">{['Email','Photo ID','Selfie','Review'].map((item,i)=>
       <li key={item} aria-current={i===current?'step':undefined} className={'border-t-4 pt-2 text-xs font-semibold sm:text-sm '+(i<current?'border-emerald-300 text-emerald-100':i===current?'border-amber-300 text-amber-200':'border-white/20 text-slate-300')}>{i<current?'✓ ':''}{item}</li>)}</ol>}
   </header>
   <div className="mx-auto max-w-3xl space-y-5 p-4 sm:p-7">
     {status?.verified&&<div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-emerald-50 px-4 py-3 text-emerald-900">
       <strong>✓ Email verified</strong><span className="break-all">{status.email}</span>
     </div>}
     {status&&!status.verified&&<fieldset disabled={busy} className="min-w-0 space-y-4">
       <p>Use an email you can access. You can correct it here. Until verified, sign in with your username and contact support for account recovery.</p>
       <label className="block font-semibold">Email address<input type="email" autoComplete="email" className={input} value={email} onChange={e=>{address(e.target.value);issued('');otp('');fail('')}}/></label>
       {ticket&&<><p role="status">Check your inbox and spam folder. The code expires in 10 minutes.</p>
       <label className="block font-semibold">6-digit email code<input className={input+' tracking-[.35em]'} inputMode="numeric" autoComplete="one-time-code" value={code} onChange={e=>otp(e.target.value.replace(/\D/g,'').slice(0,6))}/></label>
       <button className={button+' mr-3'} disabled={code.length!==6} onClick={()=>void run('verify')}>Verify email</button></>}
       <button className={ticket?outline:button} disabled={!email.trim()} onClick={()=>void run('request')}>{ticket?'Resend code':'Send verification code'}</button>
       <p className="text-slate-600">Next, have a valid photo ID ready for your ID photo and selfie.</p>
     </fieldset>}
     {current===4&&<div role="status" className="space-y-3">
       <p className="text-base font-semibold">{approved?'Your email and identity have been verified.':'We received your ID and selfie.'}</p>
       <p>{approved?'No further verification is needed.':'A Hiroma administrator will check your details. Return here to see your status. You do not need to submit again.'}</p>
       <a href="#progress" className={button}>Back to dashboard</a>
     </div>}
     {status?.verified&&!done&&<fieldset className="min-w-0 space-y-5" disabled={busy}>
       {stage===1&&<>
         {status.state==='retry'&&<p className="rounded-xl bg-amber-50 p-3 text-amber-900">The last review expired or new photos are needed. Please submit again.</p>}
         <div><p className="font-semibold">Your ID must match these account details</p>
           <div className="mt-2 flex flex-wrap gap-x-8 gap-y-2 rounded-xl bg-slate-50 p-4">
             <div><p className="text-xs text-slate-600">Full name</p><strong className="break-words">{status.full_name}</strong></div>
             <div><p className="text-xs text-slate-600">Date of birth</p><strong>{birth}</strong></div>
           </div>
           <p className="mt-2 text-xs text-slate-600">Need a correction? <a className="font-semibold underline" href="#help">Contact support</a> before continuing.</p>
         </div>
         <label className="block font-semibold">ID type<select className={input} value={type} onChange={e=>{generation.current++;choose(e.target.value);edit('');front(undefined);face(undefined);note('');fail('')}}>
           <option value="">Choose a valid photo ID</option>{IDENTITY_DOCUMENT_TYPES.map(t=><option key={t}>{t}</option>)}</select></label>
         {type&&picker(true)}
         {id&&<div><label className="block font-semibold">ID number<input className={input} autoComplete="off" maxLength={64} value={number} onChange={e=>{generation.current++;edit(e.target.value);note('')}}/></label>
         <p role="status" className="mt-2 text-slate-600">{hint||(!valid?'Enter the ID number using at least four letters or digits.':'Check the number against your ID.')}</p></div>}
       </>}
       {stage===2&&picker(false)}
       {stage===3&&id&&selfie&&<>
         <div className="rounded-xl border border-slate-200 p-4">
           <p className="font-bold">{status.full_name} · {birth}</p>
           <p className="mt-1 break-all">{type} · {number}</p>
           <div className="mt-4 grid gap-4 sm:grid-cols-2">{[id,selfie].map((blob,i)=><div key={i} className="rounded-xl bg-slate-50 p-3">
             <div className="mb-3 flex items-center justify-between"><strong>{i?'Selfie':'Photo ID'}</strong><button className="p-2 font-semibold underline" onClick={()=>go(i+1)}>{i?'Edit selfie':'Edit ID'}</button></div>
             <Photo blob={blob} label={i?'Selfie':'Photo ID'}/>
           </div>)}</div>
         </div>
       </>}
       {stage!==2&&<details open={stage===3} className="rounded-xl bg-blue-50 p-4 text-sm leading-relaxed text-slate-700">
         <summary className="cursor-pointer font-semibold text-[#102549]">How Hiroma protects your information</summary>
         <p className="mt-2">ID reading runs on your device. When you submit, a Hiroma administrator privately reviews your photos and ID number to check ownership and prevent duplicate payouts.</p>
         <p className="mt-2">Photos and the readable number are removed from active storage after review or during daily cleanup after seven days. We keep the ID type, review status and a one-way matching code for approved IDs. Contact support for privacy requests.</p>
       </details>}
       {stage===3&&<label className="flex cursor-pointer items-start gap-3 leading-relaxed"><input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-[#102549]" checked={consent} onChange={e=>agree(e.target.checked)}/> I confirm the details are correct and consent to Hiroma processing my ID and selfie for identity verification and duplicate account prevention.</label>}
       <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 pt-4">
         {stage>1&&<button className={outline+' mr-auto'} onClick={()=>go(stage-1)}>Back</button>}
         {stage===1&&<button className={button} disabled={!id||!valid} onClick={()=>go(2)}>Continue to selfie →</button>}
         {stage===2&&<button className={button} disabled={!selfie} onClick={()=>go(3)}>Review details →</button>}
         {stage===3&&<button className={button} disabled={!consent||!id||!selfie||!valid} onClick={()=>void run('submit')}>Submit for review</button>}
       </div>
     </fieldset>}
     {busy&&<p role="status">Processing…</p>}
     {error&&<p role="alert" className="rounded-xl bg-red-50 p-3 text-red-800">{error} {!status&&<button className="underline" onClick={()=>void run('reload')}>Retry</button>}</p>}
     <p className="text-xs leading-5 text-slate-600">Withdrawals are not yet enabled. Email and identity verification will be required for withdrawals.</p>
   </div>
 </section>
}

function Illustration({card}:{card:boolean}){
 return <svg className="mx-auto" aria-hidden="true" viewBox="0 0 144 88" width="144" height="88" fill="none">
   <ellipse cx="72" cy="44" rx="68" ry="41" fill="#e2ecfb"/>
   <g stroke="#587ca9" strokeWidth="2.5" strokeLinecap="round"><path d="M14 24V12h12m92 0h12v12M14 64v12h12m92 0h12V64"/></g>
   {!card&&<><path d="M24 78q2-30 34-30t34 30" fill="#183763"/><circle cx="58" cy="32" r="18" fill="#ffce98"/><path d="M39 33Q36 10 58 10T77 33L63 22Q52 31 39 33" fill="#102549"/></>}
   <g transform={card?'translate(27 16)':'translate(80 35) scale(.48)'}>
     <rect width="90" height="56" rx="7" fill="white" stroke="#183763" strokeWidth="2"/>
     <circle cx="23" cy="21" r="8" fill="#688dbd"/><path d="M9 43q1-12 14-12t14 12" fill="#688dbd"/>
     <path d="M45 18h32M45 28h22M45 38h27" stroke="#183763" strokeWidth="4" strokeLinecap="round"/>
     <circle cx="82" cy="48" r="11" fill="#ffd46b"/><path d="m77 48 4 4 6-8" stroke="#102549" strokeWidth="2.5"/>
   </g>
 </svg>
}

function Camera({isId,close,onPhoto}:{isId:boolean;close:()=>void;onPhoto:(photo:Blob)=>void}){
 const dialog=useRef<HTMLDialogElement>(null)
 const video=useRef<HTMLVideoElement>(null)
 const [front,setFront]=useState(!isId)
 const [attempt,retry]=useState(0)
 const [ready,setReady]=useState(false)
 const [error,setError]=useState('')
 const [multiple,setMultiple]=useState(false)
 const active=useRef(false)
 useEffect(()=>{
   const modal=dialog.current!
   modal.showModal()
   active.current=true
   const hide=()=>{if(document.hidden)modal.close()}
   document.addEventListener('visibilitychange',hide)
   return ()=>{
     active.current=false
     document.removeEventListener('visibilitychange',hide)
     modal.close()
   }
 },[])
 useEffect(()=>{
   const player=video.current!
   let stream:MediaStream|undefined
   let cancelled=false
   function stop(){
     stream?.getTracks().forEach(t=>t.stop())
     player.srcObject=null
   }
   async function start(){
     setError('');setReady(false)
     if(!navigator.mediaDevices?.getUserMedia){
       setError('Live camera is unavailable here. Open the portal in Safari or Chrome, or upload a photo.')
       return
     }
     try{
       const result=await navigator.mediaDevices.getUserMedia({audio:false,video:{
         facingMode:{ideal:front?'user':'environment'},width:{ideal:1920},height:{ideal:1080}
       }})
       if(cancelled){result.getTracks().forEach(t=>t.stop());return}
       stream=result
       player.srcObject=stream
       const track=stream.getVideoTracks()[0]
       track.onended=()=>{if(!cancelled){stop();setReady(false);setError('Camera disconnected. Please try again.')}}
       await player.play()
       if(cancelled)return
       setReady(true)
       const devices=await navigator.mediaDevices.enumerateDevices().catch(()=>[])
       if(!cancelled)setMultiple(devices.filter(d=>d.kind==='videoinput').length>1)
     }catch(e){
       if(cancelled)return
       stop()
       setError((e as Error).name==='NotAllowedError'
         ?'Camera access is blocked. Allow camera access in your browser settings, then try again.'
         :'Could not start the camera. Close other apps using it, or upload a photo instead.')
     }
   }
   void start()
   return ()=>{cancelled=true;stop()}
 },[front,attempt])
 function capture(){
   const player=video.current!
   if(!ready||!player.videoWidth||!player.videoHeight)return
   setReady(false)
   const canvas=document.createElement('canvas')
   const scale=Math.min(1,1500/Math.max(player.videoWidth,player.videoHeight))
   canvas.width=player.videoWidth*scale;canvas.height=player.videoHeight*scale
   canvas.getContext('2d')!.drawImage(player,0,0,canvas.width,canvas.height)
   canvas.toBlob(blob=>{
     if(!active.current)return
     if(blob)onPhoto(blob)
     else setError('Unable to take a photo. Try again.')
   },'image/jpeg',.94)
 }
 return <dialog ref={dialog} aria-labelledby="camera-title" onClose={e=>{if(!e.currentTarget.open)close()}}
   className="fixed inset-0 m-auto max-h-[95dvh] w-[94vw] max-w-xl overflow-y-auto rounded-3xl bg-[#0d2046] p-4 text-white backdrop:bg-slate-950/80">
   <div className="mb-3 flex items-center justify-between gap-3">
     <h3 id="camera-title" className="text-lg font-bold">{isId?'Take ID photo':'Take selfie'}</h3>
     <button type="button" className="rounded-xl border border-white/40 px-4 py-2" onClick={close}>Cancel</button>
   </div>
   <p className="mb-3 text-sm text-slate-200">{isId?'Fit all four corners in view. Keep the text in focus.':'Hold the same ID beside your face. Keep both visible.'}</p>
   <video ref={video} autoPlay muted playsInline className={error?'hidden':'mx-auto max-h-[54dvh] w-full rounded-xl bg-black object-contain'}/>
   {error?<div className="space-y-4">
     <p role="alert" className="rounded-xl bg-white/10 p-4">{error}</p>
     <button type="button" className="rounded-xl bg-white px-4 py-3 font-semibold text-slate-900" onClick={()=>retry(n=>n+1)}>Try camera again</button>
   </div>:<div className="mt-4 flex flex-wrap items-center justify-center gap-3">
     {multiple&&<button type="button" disabled={!ready} onClick={()=>setFront(!front)} className="rounded-xl border border-white/50 px-4 py-3">Switch camera</button>}
     <button type="button" disabled={!ready} onClick={capture} className="rounded-full bg-amber-300 px-6 py-3 font-bold text-slate-950 disabled:opacity-60">{ready?'Capture photo':'Starting camera…'}</button>
   </div>}
 </dialog>
}
