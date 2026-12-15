'use client'
import {useState} from 'react'

export default function UsernameBadge({username}:{username:string}) {
  const [label,setLabel]=useState('Copy username')
  async function copy(){
    try {
      await navigator.clipboard.writeText(username)
      setLabel('Copied!')
    } catch { setLabel('Select the username to copy manually') }
  }
  return <div className="mt-2 inline-flex max-w-full flex-wrap items-center gap-3 rounded-xl bg-slate-100 px-3 py-2 text-sm text-[#0d2046]">
    <strong className="select-all break-all"><span className="select-none">@</span>{username}</strong>
    <button type="button" onClick={copy} onBlur={()=>setLabel('Copy username')} aria-live="polite" className="text-xs font-semibold text-blue-800 underline">{label}</button>
  </div>
}
