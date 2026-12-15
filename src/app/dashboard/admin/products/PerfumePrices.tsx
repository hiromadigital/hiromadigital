'use client'
import {useState} from 'react'
import {proposedPrices} from '@/app/lib/v3Membership'

const url='/api/admin/products/v3-pricing?batch=perfume'
type Ladder={price:number;reseller_price:number;city_price:number;cost_price:number;branch_price:number}
type Review={revision:string;target:Ladder;rows:(Ladder&{name:string;id:string})[]}
const keys=['price','reseller_price','city_price','cost_price','branch_price'] as const
export default function PerfumePrices({reload}:{reload:()=>void}){
 const [review,setReview]=useState<Review>()
 const [busy,setBusy]=useState(false)
 const [message,setMessage]=useState('')
 async function request(form?:HTMLFormElement){
   setBusy(true)
   setMessage('')
   try{
     const body=form?JSON.stringify({confirmed:true,revision:review?.revision,securityPin:new FormData(form).get('pin')}):undefined
     form?.reset()
     const res=await fetch(url,body?{method:'PATCH',headers:{'Content-Type':'application/json'},body}:{cache:'no-store'})
     const data=await res.json()
     if(!res.ok){setMessage(data.error||'Refresh and review the current prices.');return}
     if(!form)setReview(data)
     else{setReview(undefined);setMessage('Updated '+data.updated+' perfume products.');reload()}
   }catch{setMessage('Refresh Products to check current prices before retrying.')}
   finally{setBusy(false)}
 }
 return <section className="mb-5 rounded-xl bg-white p-4 text-sm text-[#0d2046]">
  {!review&&<button className="rounded-lg bg-[#0d2046] px-4 py-3 font-semibold text-white" disabled={busy} onClick={()=>void request()}>Review V3 perfume prices</button>}
  {review&&<form onSubmit={e=>{e.preventDefault();void request(e.currentTarget)}}>
   <h2 className="text-lg font-bold">V3 perfume prices · {review.rows.length} products</h2>
   <p className="my-2">This changes catalog prices across all outlets. Stock and previous receipts stay unchanged. Loyalty member ₱{proposedPrices.loyalty} from bottle six and authorized dealer ₱{proposedPrices.dealer} require V3 checkout.</p>
   <div className="overflow-auto"><table className="w-full text-right text-xs">
    <thead><tr>{['Perfume','Retail','Reseller','City','Cost','Branch'].map(label=><th className="p-2 first:text-left" key={label}>{label}</th>)}</tr></thead>
    <tbody>{review.rows.map(row=><tr key={row.id} className="border-t"><th className="p-2 text-left">{row.name}</th>{keys.map(k=><td key={k} className="whitespace-nowrap p-2">{Number(row[k])!==review.target[k]&&<span className="text-slate-500">₱{Number(row[k])} → </span>}₱{review.target[k]}</td>)}</tr>)}</tbody>
   </table></div>
   <label className="my-4 block"><input required type="checkbox"/> I reviewed all {review.rows.length} perfumes and their new prices.</label>
   <label>Admin Security PIN <input required className="rounded border p-2" name="pin" type="password" autoComplete="off" inputMode="numeric"/></label>
   <button disabled={busy} className="m-2 rounded-lg bg-[#0d2046] px-4 py-3 text-white">Apply reviewed prices</button>
   <button type="button" disabled={busy} onClick={()=>{setReview(undefined);setMessage('')}}>Cancel</button>
  </form>}
  <p role="status">{message}</p>
 </section>
}
