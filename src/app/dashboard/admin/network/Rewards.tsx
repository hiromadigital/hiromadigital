import Link from 'next/link'
import {notFound} from 'next/navigation'
import prisma from '@/app/lib/prisma'
import {getCurrentUser} from '@/app/lib/auth'
import Refresh from './Refresh'
import {previewOrigin,settlementOrigin} from '@/app/lib/v3Stage'
import {rewardQuery,type MonthlyReserve,type RewardReport} from '@/app/lib/v3RewardReport'

export type Filters=Promise<{month?:string;page?:string;members?:string}>
const pesos=(n:number)=>n.toLocaleString('en-PH',{style:'currency',currency:'PHP'})
export default async function Rewards({pool,searchParams}:{pool:boolean;searchParams:Filters}){
  const live=!!settlementOrigin(process.env,true)
  if(!live&&process.env.NODE_ENV!=='development')notFound()
  const user=await getCurrentUser()
  if(!user||user.role!=='admin'||user.is_staff||user.is_admin_delegate||(user.actor_id&&user.actor_id!==user.id))notFound()
  const q=await searchParams
  const month=typeof q.month==='string'&&/^20\d\d-(0[1-9]|1[012])$/.test(q.month)?q.month:
    new Date(Date.now()+8*3600000).toISOString().slice(0,7)
  const page=Math.min(100000,Math.max(1,Math.trunc(Number(q.page))||1))
  const memberPage=Math.min(100000,Math.max(1,Math.trunc(Number(q.members))||1))
  const stage=!!previewOrigin()
  const [ready]=live?[{journal:true,preview:false}]:await prisma.$queryRaw<{journal:boolean;preview:boolean}[]>`
    SELECT coalesce(has_table_privilege(to_regclass('public.v3_reward_credits'),'SELECT'),false) journal,
    coalesce(has_table_privilege(to_regclass('public.v3_affiliate_events'),'SELECT'),false)
    AND to_regclass('public.v3_monthly_performance') IS NOT NULL preview`
  const simulation=stage&&!ready.journal&&ready.preview
  const report=ready.journal||simulation?(await prisma.$queryRaw<{report:RewardReport}[]>(rewardQuery(simulation,pool,month,page,live,memberPage)))[0].report:null
  const path='/dashboard/admin/network/'+(pool?'pool':'override')
  const link=(n:number,m=memberPage)=>path+'?month='+month+'&page='+n+'&members='+m
  const cards=pool?[
    ['Net contributions',report?.pool],['Allocated to members',simulation?report?.awarded:undefined],
    [simulation?'Unallocated pool':'Reserved for monthly review',report?report.pool-report.awarded:undefined]
  ] as const:[
    ['Sponsorship overrides',report?.direct],['Affiliate credits',report?.affiliate],['Total sponsor credits',report?report.direct+report.affiliate:undefined]
  ] as const
  return <main className="mx-auto max-w-6xl space-y-5 p-4 text-[#0d2046]">
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div><p className="text-xs font-bold uppercase tracking-widest text-amber-800">Network Management · {simulation?'Simulation':'Verified sales · Philippine time'}</p>
        <h1 className="mt-1 text-2xl font-bold">{pool?'Nationwide Pool':'Sponsorship Override'}</h1></div>
      <form action={path} className="flex gap-2"><input aria-label="Month in Philippine time" key={month} className="rounded-lg border bg-white p-2" type="month" name="month" defaultValue={month}/>
        <button className="rounded-lg bg-[#0d2046] px-4 text-sm font-semibold text-white">Show</button></form>
    </header>
    {live&&<Refresh/>}
    {live&&report?<ReserveSummary data={report.monthly}/>:<section className="grid gap-3 sm:grid-cols-3">
      {cards.map(([title,value],i)=><div key={title} className={'rounded-2xl p-5 shadow-sm '+(i?'border border-slate-200 bg-white':'bg-[#0d2046] text-white')}>
        <p className="text-sm">{title}</p><strong className="mt-2 block text-2xl">{value===undefined?'—':pesos(value)}</strong>
      </div>)}
    </section>}
    {!report?<div role="status" className="rounded-xl bg-amber-50 p-4 text-sm">V3 settlement records are unavailable on this database. No live funds are shown.</div>:<>
      <div className="rounded-xl border border-blue-100 bg-blue-50 p-4 text-sm">
        {pool?<><b>{!simulation?'Monthly payouts disabled':report.closed?'Month closed':'Month open'}</b> · {simulation?report.shares+' qualified shares · ':''}New qualifying repeat bottles contribute ₱10 each. Unallocated funds are reserved for the pool.</>:
          <>First five verified bottles earn the direct sponsor ₱50 each. Each qualifying repeat bottle earns ₱10. Credits here do not confirm withdrawal availability.</>}
        {simulation&&<p className="mt-1 font-semibold">Test transactions only. No money was paid out.</p>}
      </div>
      {live&&pool&&<section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="space-y-2 p-5">
          <h2 className="text-lg font-bold">Projected monthly distribution</h2>
          <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
            <span>All-time contributions <b>{pesos(report.accumulated??0)}</b></span>
            <span>Estimated value per share <b>{report.shares?pesos(report.pool/report.shares):'—'}</b></span>
          </div>
          <p className="text-sm">{report.qualified} of {report.participants} active resellers qualified · {report.shares} total shares</p>
          <p className="text-sm text-slate-600">The first 10 verified bottles from direct referrals qualify an approved reseller each month. Each additional bottle earns one projected share. Only purchases verified after approval count. Estimates use current account status.</p>
          {!report.shares&&<p className="text-sm font-semibold text-amber-800">No shares yet. The full monthly amount remains reserved.</p>}
        </div>
        <div className="overflow-auto"><table className="w-full whitespace-nowrap text-left text-sm">
          <thead className="bg-slate-50 text-xs text-slate-600"><tr>{['Reseller','Buying referrals','Verified bottles','Qualification','Shares','Estimated amount'].map(h=><th className="p-4" key={h}>{h}</th>)}</tr></thead>
          <tbody>{report.members?.map(m=><tr key={m.username} className="border-t border-slate-100">
            <td className="p-4 font-semibold">@{m.username}</td><td className="p-4">{m.directs}</td><td className="p-4">{m.bottles}</td>
            <td className="p-4">{m.bottles>=10?<strong className="text-emerald-700">Qualified</strong>:m.bottles+' / 10'}<progress aria-label="Qualification progress" className="mt-1 block h-1.5 w-24 accent-emerald-600" max={10} value={Math.min(m.bottles,10)}/></td>
            <td className="p-4">{m.shares}</td><td className="p-4 font-bold">{pesos(m.centavos/100)}</td>
          </tr>)}</tbody>
        </table></div>
        {!report.participants&&<p className="p-5 text-sm text-slate-500">No active approved resellers for this month.</p>}
        <nav className="flex justify-between p-4 text-sm">{memberPage>1?<Link href={link(page,memberPage-1)}>← Previous resellers</Link>:<span/>}
          {(report.participants??0)>20*memberPage&&<Link href={link(page,memberPage+1)}>Next resellers →</Link>}</nav>
      </section>}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap justify-between gap-2 p-5"><h2 className="font-bold">Transaction history</h2>
          <span className="text-sm text-slate-600">{report.bottles} {pool?'pool-eligible':'credited'} bottles · {report.count} receipts · {report.reversals} reversed</span></div>
        <div className="overflow-auto"><table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs text-slate-600"><tr>{['Receipt · PHT','Outlet','Buyer','Direct sponsor','Bottles',pool?'Contribution':'Credit',...(live?['Total reserved']:[]),'Status'].map(h=><th className="whitespace-nowrap p-4" key={h}>{h}</th>)}</tr></thead>
          <tbody>{report.entries.map(r=><tr key={r.ref} className="border-t border-slate-100">
            <td className="p-4"><details><summary className="cursor-pointer whitespace-nowrap">{r.stamp}</summary><code className="text-xs">{r.ref}</code></details></td>
            <td className="p-4">{r.outlet}</td><td className="p-4">@{r.buyer}</td><td className="p-4">@{r.sponsor}</td><td className="p-4">{r.units}</td>
            <td className="p-4"><strong className={r.reversed?'line-through':''}>{pesos(pool?r.pool:r.direct+r.affiliate)}</strong>
              <small className="block whitespace-nowrap">{pool?'Pool':r.affiliate?'Affiliate':'Override'} · {r.units} × {pesos((pool?r.pool:r.direct+r.affiliate)/r.units)}</small></td>
            {live&&<td className="p-4 font-semibold">{pesos(r.affiliate+r.direct+r.pool)}</td>}
            <td className="p-4"><span className={r.reversed?'text-red-700':'text-emerald-700'}>{r.reversed?'Reversed':pool?'Funded':'Credited'}</span></td>
          </tr>)}</tbody></table></div>
        {!report.entries.length&&<p className="p-8 text-center text-sm text-slate-500">No transactions on this page.</p>}
        <nav className="flex justify-between border-t p-4 text-sm">{page>1?<Link href={link(page-1)}>← Previous</Link>:<span/>}Page {page}
          {report.count>page*20?<Link href={link(page+1)}>Next →</Link>:<span/>}</nav>
      </section>
    </>}
  </main>
}

function ReserveSummary({data:m}:{data:MonthlyReserve}){
  const count=(n:number)=>n.toLocaleString('en-PH')
  const lines=[
    ['Affiliate credits',m.affiliate_units,50,m.affiliate],
    ['Sponsorship overrides',m.override_units,10,m.direct],
    ['Nationwide pool',m.pool_units,10,m.pool],
  ] as const
  return <section aria-label="Monthly bottle sales and reserves" className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
    <div className="grid gap-5 bg-[#0d2046] p-5 text-white sm:grid-cols-3">
      {[
        ['Verified bottles sold',count(m.sold),'V3 member sales this month'],
        ['Expected commissions',pesos(m.commissions),'Affiliate credits + overrides'],
        ['Total reserved',pesos(m.reserved),'Commissions + nationwide pool'],
      ].map(([label,value,detail])=><div key={label}>
        <p className="text-sm">{label}</p>
        <strong className="my-1 block break-words text-2xl tabular-nums">{value}</strong>
        <p className="text-xs text-blue-100">{detail}</p>
      </div>)}
    </div>
    <div className="grid divide-y divide-slate-200 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
      {lines.map(([label,units,rate,amount])=><div key={label} className="p-5">
        <h2 className="text-sm font-semibold">{label}</h2>
        <p className="mt-1 text-sm text-slate-600">{count(units)} {units===1?'bottle':'bottles'} × ₱{rate}</p>
        <strong className="mt-1 block text-xl tabular-nums">{pesos(amount)}</strong>
      </div>)}
    </div>
    <p className="border-t border-slate-100 px-5 py-3 text-xs text-slate-600">Each qualifying repeat bottle counts once in sales and reserves ₱20 in total, split equally between the sponsor and the pool. These figures show allocations before payouts.</p>
  </section>
}
