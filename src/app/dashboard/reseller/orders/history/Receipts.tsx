import Link from 'next/link'
import type { purchaseHistory } from '@/app/lib/purchaseHistory'

const money = new Intl.NumberFormat('en-PH',{style:'currency',currency:'PHP'})
const date = new Intl.DateTimeFormat('en-PH',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Manila'})
const path = '/dashboard/reseller/orders/history'

type HistoryData = NonNullable<Awaited<ReturnType<typeof purchaseHistory>>>

export default function Receipts({data,page}:{data:HistoryData;page:number}) {
  const {membership,receipts,more} = data
  return <div className="mx-auto max-w-3xl space-y-4 py-2 text-[#0d1b3e]">
    <Link href="/dashboard/reseller" className="text-sm font-medium">← Dashboard</Link>
    <header className="rounded-2xl bg-[#0d1b3e] p-6 text-white">
      <h1 className="text-2xl font-bold">Purchase history</h1>
      <p className="mt-2 text-sm text-slate-200">Registration and completed purchases · Philippine time</p>
      <p className="mt-4 font-semibold text-amber-200">{membership.bottles}/{membership.goal} stamps · {membership.activated_at?'Activated':'Activation in progress'}</p>
    </header>
    <Link className="inline-block text-sm font-semibold text-blue-700" href="/dashboard/reseller/orders">Track all orders and payments →</Link>
    {!receipts.length && <p>No purchases on this page.</p>}
    {receipts.map(r=>{
      const lines=r.items ?? []
      const count=lines.reduce((sum,item)=>sum+item.quantity,0)
      return <article key={r.id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap justify-between gap-2 text-xs">
          <time dateTime={r.placed.toISOString()}>{r.registration?'Registered':'Ordered'} · {date.format(r.placed)} PHT</time>
          <span className="rounded-full bg-emerald-50 px-3 py-1 font-semibold text-emerald-800">{r.registration?'Paid · Registration':'Paid & delivered'}</span>
        </div>
        <h2 className="mt-3 text-lg font-bold">{r.seller}</h2>
        <p className="text-sm text-slate-600">{r.kind} · @{r.username}</p>
        <p className="mt-1 text-xs text-slate-500">{r.address?'Current outlet address · '+r.address:'Outlet address unavailable'}</p>
        {r.reference && <p className="mt-2 text-xs">Order #{r.reference}</p>}
        <ul className="mt-4 divide-y divide-slate-100 border-y border-slate-100">
          {lines.map((item,i)=><li key={i} className="flex justify-between gap-3 py-3 text-sm">
            <div><strong>{item.name}</strong><p className="text-xs text-slate-500">{item.quantity} × {money.format(item.price)}</p></div>
            <span>{money.format(item.subtotal)}</span>
          </li>)}
        </ul>
        <div className="flex justify-between py-3 text-sm font-bold"><span>Total · {count} {count===1?'bottle':'bottles'}</span>{money.format(r.total)}</div>
        {r.stamps>0 ? <div className="flex flex-wrap justify-between gap-2 rounded-xl bg-amber-50 p-3 text-sm font-semibold text-amber-900">
          <span>+{r.stamps} activation {r.stamps===1?'stamp':'stamps'}</span>
          <span>Progress {r.progress}/{membership.goal}</span>
        </div> : <p className="text-xs text-slate-500">No activation stamps added</p>}
      </article>
    })}
    <nav className="flex gap-6 text-sm font-semibold text-blue-700">
      {page>1 && <Link href={path+'?page='+(page-1)}>← Newer</Link>}
      {more && <Link href={path+'?page='+(page+1)}>Older →</Link>}
    </nav>
  </div>
}
