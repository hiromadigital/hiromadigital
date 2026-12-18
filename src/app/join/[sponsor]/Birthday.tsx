'use client'
import {useState} from 'react'

const months=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']
const pad=(n:number)=>String(n).padStart(2,'0')
const style='min-w-0 rounded-lg border border-slate-300 bg-slate-50 px-1 py-2.5 text-sm'

export default function Birthday({disabled,onChange}:{disabled:boolean;onChange:(iso:string)=>void}){
  const [year,setYear]=useState(0)
  const [month,setMonth]=useState(0)
  const [day,setDay]=useState(0)
  const current=new Date().getFullYear()
  function count(y:number,m:number){return new Date(y||2000,m||1,0).getDate()}
  function select(y:number,m:number,d:number){
    if(d>count(y,m))d=0
    setYear(y);setMonth(m);setDay(d)
    onChange(y&&m&&d?y+'-'+pad(m)+'-'+pad(d):'')
  }
  return <div className="mt-1 grid grid-cols-[1fr_1fr_1.2fr] gap-1">
    <select id="birthday" className={style} disabled={disabled} aria-label="Birth month" required value={month||''} onChange={e=>select(year,+e.target.value,day)}>
      <option value="">Month</option>{months.map((m,i)=><option key={m} value={i+1}>{m}</option>)}
    </select>
    <select className={style} disabled={disabled} aria-label="Birth day" required value={day||''} onChange={e=>select(year,month,+e.target.value)}>
      <option value="">Day</option>{Array.from({length:count(year,month)},(_,i)=><option key={i}>{i+1}</option>)}
    </select>
    <select className={style} disabled={disabled} aria-label="Birth year" required value={year||''} onChange={e=>select(+e.target.value,month,day)}>
      <option value="">Year</option>{Array.from({length:current-1899},(_,i)=><option key={i}>{current-i}</option>)}
    </select>
  </div>
}
