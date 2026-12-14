'use client'
import {useEffect,useState} from 'react'
import {blankAddress,formatAddress,type Address} from '@/app/lib/v3Fulfillment'

type Place={name:string;code:string}
type Area='region'|'province'|'city'|'barangay'
const fields: [Area,string][]=[['region','Region'],['province','Province'],['city','City / Municipality'],['barangay','Barangay']]
const style='mt-1 block w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-900'
export type Destination={label:string;location?:Address}

export default function ShopAddress({delivery,initial,confirm}:{delivery:boolean;initial?:Destination;confirm:(a:Destination)=>void}){
  const [registered,setRegistered]=useState('')
  const [address,setAddress]=useState(initial?.location??blankAddress)
  const [manual,setManual]=useState(!!initial?.location)
  const [places,setPlaces]=useState<Partial<Record<Area,Place[]>>>({})
  const [error,setError]=useState('')
  const [previous,setPrevious]=useState('')
  useEffect(()=>{
    const controller=new AbortController()
    const options={signal:controller.signal,cache:'no-store' as const}
    fetch('/api/auth/me',options).then(r=>r.json()).then(d=>setRegistered(d.user?.address?.trim()||'')).catch(()=>{})
    fetch('/api/v3/preview-orders',options).then(r=>r.json()).then(d=>setPrevious(d[0]?.delivery_address||'')).catch(()=>{})
    return ()=>controller.abort()
  },[])
  const {region,province,city}=address
  useEffect(()=>{
    if(manual)return
    const controller=new AbortController()
    async function load(){
      const get=async(path:string):Promise<Place[]>=>{
        const r=await fetch('https://psgc.gitlab.io/api/'+path+'/',{signal:controller.signal,referrerPolicy:'no-referrer'})
        if(!r.ok)throw Error()
        const data:Place[]=await r.json()
        return data.filter(p=>/^\d+$/.test(p.code)&&typeof p.name==='string').sort((a,b)=>a.name.localeCompare(b.name))
      }
      const selected={region,province,city}
      const code=(k:keyof typeof selected)=>places[k]?.find(p=>p.name===selected[k])?.code
      let key:Area, options:Place[]
      if(!places.region){key='region';options=await get('regions')}
      else if(code('region')&&!places.province){
        key='province';options=await get('regions/'+code('region')+'/provinces')
        if(!options.length){options=[{name:'DIRECT',code:'0'}];if(!controller.signal.aborted)setAddress(a=>({...a,province:'DIRECT'}))}
      }else if(code('province')&&!places.city){
        key='city';options=await get((province==='DIRECT'?'regions/'+code('region'):'provinces/'+code('province'))+'/cities-municipalities')
      }else if(code('city')&&!places.barangay){
        key='barangay';options=await get('cities-municipalities/'+code('city')+'/barangays')
      }else return
      if(!options.length)throw Error()
      if(!controller.signal.aborted)setPlaces(p=>({...p,[key]:options}))
    }
    load().catch(()=>{if(!controller.signal.aborted)setManual(true)})
    return ()=>controller.abort()
  },[manual,places,region,province,city])
  function choose(k:Area,value:string){
    const next={...address,[k]:value}, lists={...places}
    for(const [child] of fields.slice(fields.findIndex(([field])=>field===k)+1)){
      next[child]='';delete lists[child]
    }
    setAddress(next);setPlaces(lists)
  }
  return <section className="space-y-4 text-sm">
    <div><h2 className="text-base font-bold">{delivery?'Delivery address':'Find a pickup partner'}</h2>
      <p className="text-slate-600">{delivery?'Hiroma Main ships to this address.':'We use your location to suggest a pickup outlet.'} Use fictional details for this preview.</p></div>
    {[registered,previous!==registered?previous:''].map((label,i)=>label&&
      <button key={i} className="block w-full rounded-xl border p-3 text-left" onClick={()=>confirm({label})}>
        <strong>{i?'Use last order address':'Use registered address'} →</strong><span className="block">{label}</span></button>)}
    <div className="flex justify-between"><strong>Enter address</strong>
      <button className="text-blue-800" onClick={()=>{setManual(!manual);setAddress(blankAddress);setPlaces({})}}>{manual?'Use location lists':'Type manually'}</button></div>
    <div className="grid gap-3 sm:grid-cols-2">
      {fields.map(([k,label])=>k==='province'&&address.province==='DIRECT'?null:<label key={k}>{label}
        {manual?<input className={style} maxLength={100} value={address[k]} onChange={e=>setAddress({...address,[k]:e.target.value})}/>:
          <select className={style} disabled={!places[k]} value={address[k]} onChange={e=>choose(k,e.target.value)}>
            <option value="">Select {label.toLowerCase()}</option>{places[k]?.map(p=><option key={p.code}>{p.name}</option>)}
          </select>}</label>)}
      <label>House number, street or purok<input className={style} maxLength={100} value={address.street} onChange={e=>setAddress({...address,street:e.target.value})}/></label>
      <label>ZIP code<input className={style} inputMode="numeric" maxLength={4} value={address.zip} onChange={e=>setAddress({...address,zip:e.target.value})}/></label>
    </div>
    {error&&<p role="alert" className="text-red-700">{error}</p>}
    <button className="rounded-xl bg-[#10254c] px-5 py-3 font-semibold text-white" onClick={()=>{
      const label=formatAddress(address)
      if(!label)return setError('Complete all address fields and enter a four-digit ZIP code.')
      confirm({label,location:address})
    }}>{delivery?'Continue to products':'Find pickup partner'} →</button>
  </section>
}
