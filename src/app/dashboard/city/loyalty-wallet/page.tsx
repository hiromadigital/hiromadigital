import PilotLoad from '../../PilotLoad'
import {notFound} from 'next/navigation'
import {getCurrentUser} from '@/app/lib/auth'
import {settlementOrigin} from '@/app/lib/v3Stage'
import prisma from '@/app/lib/prisma'
import Wallet from '../../LoyaltyWallet'
export const dynamic='force-dynamic'
export default async function Page(){
 if(!settlementOrigin())return <Wallet admin={false}/>
 const user=await getCurrentUser()
 if(!user||user.role!=='city'||user.is_staff||user.actor_id||user.is_admin_delegate)notFound()
 const [outlet]=await prisma.$queryRaw<{balance:string|null}[]>`SELECT balance::text FROM v3_checkout_outlets WHERE id=${user.id}`
 if(!outlet)notFound()
 const rows=await prisma.$queryRaw<{method:string;tendered:number|null;payment_ref:string;units:number;price:number;approved:boolean|null;name:string;submitted_at:Date}[]>`
 SELECT s.method,s.tendered::float8,s.payment_ref,s.units,s.price,s.approved,p.name,s.submitted_at FROM v3_sale_submissions s
 JOIN products p ON p.id=s.product_id WHERE s.outlet_id=${user.id} ORDER BY submitted_at DESC LIMIT 50`
 return <main className="mx-auto max-w-3xl space-y-3 p-5 text-slate-900">
 <h1 className="text-2xl font-bold">Sales & load</h1>
 {outlet.balance!==null&&<p>Available City load after pending receipts · ₱{outlet.balance}</p>}
 {outlet.balance!==null&&<PilotLoad/>}
 <p>{rows.length?'Latest receipts':'No receipts yet.'}</p>
 {rows.map(r=><article className="rounded-xl bg-white p-4 shadow-sm" key={r.payment_ref}>
 <strong>{r.payment_ref} · {r.approved===null?'Pending review':r.approved?'Completed':'Rejected'}</strong>
 <p>{r.submitted_at.toLocaleString('en-PH',{timeZone:'Asia/Manila'})} · {r.units} × {r.name} · ₱{r.price*r.units}</p>
 {r.tendered!==null&&<p>{r.method==='cash'?'Cash':'GCash'} received ₱{r.tendered} · Change ₱{(r.tendered-r.price*r.units).toFixed(2)}</p>}
 {outlet.balance!==null&&r.price!==199&&r.approved!==false&&<p>City load {r.approved?'deducted':'held'} · ₱{r.units*(r.price-199)}</p>}
 </article>)}</main>
}
