'use client'
import styles from './MemberCards.module.css'
import {useEffect,useState} from 'react'
import QRCode from 'qrcode'

export default function AffiliateCard({link,directs,resellerInvite=false}:{link:string;directs:number;resellerInvite?:boolean}){
  const [qr,setQr]=useState('')
  const [message,setMessage]=useState('')
  useEffect(()=>{
    let live=true
    setQr('');setMessage('')
    QRCode.toDataURL(link,{width:720,margin:4}).then(url=>{if(live)setQr(url)}).catch(()=>{if(live)setMessage('Use Copy link instead.')})
    return ()=>{live=false}
  },[link])
  async function share(){
    const file=new File([await (await fetch(qr)).blob()],'HIROMA-referral.png',{type:'image/png'})
    if(navigator.canShare?.({files:[file]})) await navigator.share({files:[file],text:link})
    else {const a=document.createElement('a');a.href=qr;a.download=file.name;a.click()}
  }
  return <section id="affiliate" className={`rounded-3xl ${styles.surface} ${styles.affiliate}`}>
    <h2 className="text-lg font-bold">My affiliate link</h2>
    <p className="mt-2 text-sm">Your username is <strong>@{link.split('/').pop()}</strong>. {resellerInvite?'Invite new loyalty members with this link or registration QR.':'You can share your link before loyalty activation.'}</p>
    {resellerInvite&&<p className="mt-5 text-center text-xs font-bold uppercase tracking-widest">Scan to register</p>}
    {qr && <img className={resellerInvite?'mx-auto w-72 max-w-full':'mx-auto w-44'} src={qr} alt="Scan to register with my sponsor link"/>}
    <p className="break-all rounded-lg bg-white/10 p-3 text-sm">{link}</p>
    <div className="my-3 flex gap-2 text-sm font-semibold">
      <button className="flex-1 rounded-lg bg-[#0d2046] p-3 text-white" onClick={async()=>{
        try{await navigator.clipboard.writeText(link);setMessage('Link copied.')}catch{setMessage('Select the link above to copy it.')}
      }}>Copy link</button>
      <button className="flex-1 rounded-lg border p-3" disabled={!qr} onClick={()=>share().catch(()=>setMessage('QR sharing cancelled.'))}>Share QR code</button>
    </div>
    <p role="status" className="text-xs">{message}</p>
    <p className="my-4 flex justify-between border-t pt-4">{resellerInvite?'Direct loyalty registrations':'Direct referrals'} <strong>{directs}</strong></p>
    <p className="text-xs leading-5 text-white/85">Free registration. Sharing a link or registering a member earns no commission.</p>
  </section>
}
