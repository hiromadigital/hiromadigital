'use client'
import {useEffect,useRef,useState} from 'react'
import {IDENTITY_DOCUMENT_TYPES} from '@/app/lib/identityDocumentInput'
import {suggestId} from '@/app/lib/suggestId'

type Status={email:string;verified:boolean;full_name:string;birthday:string;state:string;locked_type:string|null}
type Worker={recognize:(image:Blob)=>Promise<{data:{text:string}}>;terminate:()=>Promise<void>}
type OCR={createWorker:(lang:string,mode:number,options:object)=>Promise<Worker>}
const url='/api/v3/verification'
const button='rounded-xl bg-[#0d2046] px-5 py-3 font-semibold text-white disabled:opacity-40'
const input='mt-1 block w-full rounded-xl border border-slate-300 bg-white p-3'
async function call(body?:FormData|object){
 const res=await fetch(url,{cache:'no-store',...(body?{method:'POST',...(body instanceof FormData?{body}:{body:JSON.stringify(body),headers:{'Content-Type':'application/json'}})}:{})})
 const result=await res.json().catch(()=>null)
 if(!res.ok||!result)throw Error(result?.error||'Verification unavailable. Try again.')
 return result
}

async function resize(file:File){
 const image=await createImageBitmap(file)
 const scale=Math.min(1,1500/Math.max(image.width,image.height))
 const c=document.createElement('canvas')
 c.width=image.width*scale;c.height=image.height*scale
 c.getContext('2d')!.drawImage(image,0,0,c.width,c.height)
 image.close()
 if(Math.min(c.width,c.height)<240)throw Error('Photo too small. Please retake it.')
 return new Promise<Blob>((resolve,reject)=>c.toBlob(b=>b?resolve(b):reject(Error('Invalid photo.')),'image/jpeg',.88))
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

function Photo({blob}:{blob:Blob}){
 const [src,set]=useState('')
 useEffect(()=>{const link=URL.createObjectURL(blob);set(link);return ()=>URL.revokeObjectURL(link)},[blob])
 return src?<img src={src} alt="Selected photo" className="mt-2 max-h-52 rounded-lg"/>:null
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
 const generation=useRef(0)
 async function load(){
   const data:Status=await call()
   set(data);address(data.email);choose(data.locked_type||'')
   if(data.verified)onVerified?.()
 }
 useEffect(()=>{void load().catch(e=>fail(e.message));return ()=>{generation.current++}},[])
 async function run(step:string){
   wait(true);fail('')
   try{
     if(step==='submit'&&id&&selfie&&consent){
       generation.current++
       const form=new FormData()
       form.set('type',type);form.set('number',number);form.set('consent','yes')
       form.set('id',id,'front.jpg');form.set('selfie',selfie,'selfie.jpg')
       await call(form);front(undefined);face(undefined);edit('');agree(false)
     }else if(step==='request'){
       const result=await call({step,email});issued(result.ticket);otp('');return
     }else if(step==='verify'){await call({step,email,ticket,code});issued('')}
     await load()
   }catch(e){fail((e as Error).message)}
   finally{wait(false)}
 }
 async function pick(file:File,isId:boolean){
   wait(true);fail('')
   if(isId){front(undefined);edit('');note('');generation.current++}else face(undefined)
   try{
     const blob=await resize(file)
     if(!isId){face(blob);return}
     front(blob)
     note('Reading your ID on this device. You can also type the number.')
     const token=generation.current
     void readId(blob,type).catch(()=>'').then(value=>{
       if(generation.current!==token)return
       edit(value);note(value?'Suggested number. Check it against your ID and correct any errors.':'Please type your ID number.')
     })
   }catch{fail('Choose a clear JPG or PNG photo, at least 240 pixels on each side.')}
   finally{wait(false)}
 }
 return <section className="space-y-5 rounded-2xl border bg-white p-5 text-sm">
   <p>Verify your email and identity before requesting a withdrawal. Withdrawals are not yet enabled.</p>
   {status?<><h2 className="text-lg font-bold">1. Email verification</h2>
   {status.verified?<p className="break-all text-emerald-800">✓ Verified · {status.email}</p>:<fieldset disabled={busy} className="space-y-3">
     <label className="block">Use an email you can access. You can correct it here. Until verified, use your username to sign in and contact support for recovery.<input type="email" autoComplete="email" className={input} value={email} onChange={e=>{address(e.target.value);issued('');otp('')}}/></label>
     <button className={button} onClick={()=>void run('request')}>{ticket?'Resend code':'Send verification code'}</button>
     {ticket&&<><label className="block">6-digit email code · expires in 10 minutes<input className={input} inputMode="numeric" autoComplete="one-time-code" value={code} onChange={e=>otp(e.target.value.replace(/\D/g,'').slice(0,6))}/></label>
       <button className={button} disabled={code.length!==6} onClick={()=>void run('verify')}>Verify email</button></>}
   </fieldset>}
   <h2 className="text-lg font-bold">2. Identity verification</h2>
   {!status.verified?<p>Verify your email first. Have a valid photo ID ready for the next step.</p>:
     status.state==='approved'?<p className="text-emerald-800">✓ Identity verified</p>:
     status.state==='submitted'?<p>Your ID and selfie are awaiting Admin review.</p>:
     <fieldset className="space-y-4" disabled={busy}>
       {status.state==='retry'&&<p className="text-amber-900">Review expired or new photos needed. Please submit again.</p>}
       <p>Use a valid photo ID matching <strong>{status.full_name}</strong> · {status.birthday}. Contact support if your details need correction.</p>
       <label className="block">ID type<select className={input} value={type} disabled={!!status.locked_type} onChange={e=>{generation.current++;choose(e.target.value);edit('');front(undefined);face(undefined);note('')}}>
         <option value="">Select ID type</option>{IDENTITY_DOCUMENT_TYPES.map(t=><option key={t}>{t}</option>)}</select></label>
       <p>Hiroma uses these photos and your ID number to check ownership and prevent duplicate payouts. ID reading runs on your device. Only submit if you agree to private Admin review. We remove photos and the readable number from active storage after review or during daily cleanup after seven days. We keep the ID type, a one-way matching code for approved IDs, and review status. Contact support for privacy requests.</p>
       {type&&<div key={type} className="space-y-4">
         <p className="font-semibold">ID photo · include all corners and keep the number clear.</p>
         <div className="flex flex-wrap gap-2">{[false,true].map(camera=><label key={String(camera)} className="cursor-pointer rounded-xl border px-4 py-3 font-semibold focus-within:ring">{camera?'Take ID photo':'Upload ID photo'}
           <input type="file" accept="image/*" capture={camera?'environment':undefined} className="sr-only" onChange={e=>{const file=e.target.files?.[0];if(file)void pick(file,true);e.target.value=''}}/></label>)}</div>
         {id&&<Photo blob={id}/>}
         <label className="block">ID number<input className={input} autoComplete="off" maxLength={64} value={number} onChange={e=>{generation.current++;edit(e.target.value);note('')}}/></label>
         {hint&&<p role="status">{hint}</p>}
         <label className="block font-semibold">Take a selfie holding the same ID. Keep your face and the ID visible.
           <input type="file" className={input} accept="image/*" capture="user" onChange={e=>{const file=e.target.files?.[0];if(file)void pick(file,false);e.target.value=''}}/></label>
         {selfie&&<Photo blob={selfie}/>}
         <label className="block"><input type="checkbox" checked={consent} onChange={e=>agree(e.target.checked)}/> I confirm the details are correct and consent to Hiroma processing my ID and selfie for identity verification and duplicate account prevention.</label>
         <button className={button} disabled={!consent||!id||!selfie||number.trim().length<4} onClick={()=>void run('submit')}>Submit for review</button>
       </div>}
     </fieldset>}
   </>:!error&&<p>Loading…</p>}
   {busy&&<p role="status">Processing…</p>}
   {error&&<p role="alert" className="text-red-800">{error} {!status&&<button className="underline" onClick={()=>void run('reload')}>Retry</button>}</p>}
 </section>
}
