import {Resend} from 'resend'
import {previewOrigin} from './v3Stage'

export async function sendJoinCode(email:string,code:string,id:string,env:NodeJS.ProcessEnv=process.env){
  const subject='Verify your HIROMA Digital account'
  const text=`Your HIROMA Digital verification code is ${code}. It expires in 10 minutes. Never share this code. If you didn't request it, ignore this email.`
  return deliver(email,subject,text,'join-'+id,code,env)
}

export async function sendUsername(email:string,username:string,kind:'welcome'|'reminder',id:string,env:NodeJS.ProcessEnv=process.env){
  if(!/^[a-z0-9_.-]+$/i.test(username))return false
  const subject=kind==='welcome'?'Welcome to HIROMA Digital':'Your HIROMA Digital username'
  const text=subject+'\n\nYour username is '+username+'.\n\nSign in with your username or verified email and your password at https://portal.hiromadigital.com/login/member.\nNever share your password or verification codes.'
  const sent=await deliver(email,subject,text,kind+'-'+id,null,env)
  if(!sent)console.error('HIROMA username email unavailable',kind)
  return sent
}

async function deliver(email:string,subject:string,text:string,keyId:string,code:string|null,env:NodeJS.ProcessEnv){
  try {
    if(env.V3_EMAIL_TRANSPORT==='mailpit'){
      if(!previewOrigin(env))return false
      const response=await fetch('http://127.0.0.1:18025/api/v1/send',{
        method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(5000),
        body:JSON.stringify({From:{Email:'membership@hiroma.test'},To:[{Email:email}],Subject:subject,Text:text})
      })
      return response.ok
    }
    const key=env.RESEND_API_KEY?.trim(),from=env.EMAIL_FROM?.trim()
    if(env.NODE_ENV!=='production' && env.V3_EMAIL_TRANSPORT!=='resend')return false
    if(!key||!from|| (env.V3_EMAIL_TRANSPORT && env.V3_EMAIL_TRANSPORT!=='resend'))return false
    const reset=keyId.startsWith('password-')
    const client=new Resend(key)
    const send=()=>client.emails.send({
      from,to:[email],subject,text,
      html:code?`<div style="max-width:480px;margin:auto;font-family:Arial,sans-serif;color:#0d2046">
        <div style="background:#070f2c;color:white;padding:22px;letter-spacing:4px">HIROMA DIGITAL</div>
        <h2>${reset?'Reset your password':'Verify your email'}</h2><p>${reset?'Enter this code on the Forgot password screen.':'Enter this code in your dashboard to verify your email.'}</p>
        <div style="font-size:32px;letter-spacing:6px;font-weight:bold">${code}</div>
        <p>This code expires in 10 minutes. Never share it with anyone.</p>
        <p>If you didn't request this code, you can ignore this email.</p></div>`:undefined
    },{idempotencyKey:keyId})
    const attempt=async()=>{try{return await send()}catch{return null}}
    let result=await attempt()
    if(reset && !result?.data?.id){
      const status=result?.error?.statusCode
      if(!status || status===429 || status>=500){
        // Reuse the same idempotency key and OTP if the first response was lost.
        await new Promise(resolve=>setTimeout(resolve,1200))
        result=await attempt()
      }
      if(!result?.data?.id)console.error('Recovery email rejected',result?.error?.name??'transport')
    }
    return Boolean(result?.data?.id)
  } catch {return false}
}

export function sendPasswordCode(email:string,code:string,id:string){
  const text = 'Your HIROMA Digital password reset code is '+code+'. It expires in 10 minutes. Never share this code, even with support. If you did not request this, ignore this message.'
  return deliver(email,'Reset your HIROMA Digital password',text,'password-'+id,code,process.env)
}
