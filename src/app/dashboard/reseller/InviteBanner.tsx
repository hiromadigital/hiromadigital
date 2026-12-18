'use client'

import Link from 'next/link'
import {useState} from 'react'

export default function InviteBanner({link,member=false}:{link:string;member?:boolean}){
  const Action=member?'a':Link
  const [message,setMessage]=useState('')
  async function copy(){
    try{
      await navigator.clipboard.writeText(link)
      setMessage('Link copied.')
    }catch{setMessage('Press and hold the link to copy it.')}
  }
  async function share(){
    if(!navigator.share){await copy();return}
    try{
      await navigator.share({title:'Hiroma',text:'Join Hiroma as a loyalty member.',url:link})
      setMessage('')
    }catch(error){
      if(!(error instanceof Error&&error.name==='AbortError'))setMessage('Use Copy link to share the invitation.')
    }
  }
  const button='flex min-h-11 items-center justify-center rounded-xl border border-white/40 px-3 py-2 text-center text-sm font-semibold hover:bg-white/10'
  return <section aria-label="Invite loyalty members" className="mb-4 flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-[#102445] p-5 text-white shadow-sm">
    <div className="min-w-0">
      <h2 className="text-base font-bold text-[#ffdc83]">Invite loyalty members</h2>
      <p className="mt-1 select-all break-all text-sm">{link}</p>
      <p role="status" className="text-sm text-emerald-200">{message}</p>
    </div>
    <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap">
      <button type="button" onClick={copy} className="min-h-11 rounded-xl bg-[#ffdc83] px-3 py-2 text-sm font-bold text-[#102445]">Copy link</button>
      <button type="button" onClick={share} className={button}>Share link</button>
      <Action className={button} href={member?'#affiliate':'/dashboard/reseller/affiliate-link'}>Show QR</Action>
      <Action className={button} href={member?'#id':'/dashboard/reseller/digital-id'}>Digital ID</Action>
    </div>
  </section>
}
