import {Resend} from 'resend'
import {previewOrigin} from './v3Stage'

export async function sendJoinCode(email:string,code:string,id:string,env:NodeJS.ProcessEnv=process.env){
  const subject='Verify your HIROMA Digital account'
  const text=`Your HIROMA Digital verification code is ${code}. It expires in 10 minutes. Never share this code. If you didn't request it, ignore this email.`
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
    const {data,error}=await new Resend(key).emails.send({
      from,to:[email],subject,text,
      html:`<div style="max-width:480px;margin:auto;font-family:Arial,sans-serif;color:#0d2046">
        <div style="background:#070f2c;color:white;padding:22px;letter-spacing:4px">HIROMA DIGITAL</div>
        <h2>Verify your email</h2><p>Enter this code to complete your registration.</p>
        <div style="font-size:32px;letter-spacing:6px;font-weight:bold">${code}</div>
        <p>This code expires in 10 minutes. Never share it with anyone.</p>
        <p>If you didn't request this code, you can ignore this email.</p></div>`
    },{idempotencyKey:'join-'+id})
    return !error && Boolean(data?.id)
  } catch {return false}
}
