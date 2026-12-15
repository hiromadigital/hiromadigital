import {previewOrigin} from '@/app/lib/v3Stage'
import {demoReport,rehearsalOwner} from '@/app/lib/localLoadRehearsal'
import {notFound} from 'next/navigation'
import prisma from '@/app/lib/prisma'
import {walletOwner} from '@/app/lib/v3CityWallet'
import LoadForm from './LoadForm'

const money=(value:string|number)=>'₱'+Number(value).toLocaleString('en-PH')
export default async function Wallet({admin}:{admin:boolean}){
  if(!previewOrigin()){
    const owner=await rehearsalOwner(admin)
    if(!owner)notFound()
    const requests=(await demoReport(admin,owner.id)).map(r=>({
      id:String(r.id),outlet:String(r.outlet),reference:String(r.reference),pesos:String(r.pesos),
      approved:r.approved===null?null:Boolean(r.approved),stamp:String(r.stamp),
      reviewer:r.reviewer?String(r.reviewer):null,reviewed:r.reviewed?String(r.reviewed):null
    }))
    const total=requests.reduce((sum,r)=>sum+(r.approved?Number(r.pesos):0),0)
    return <Panel admin={admin} requests={requests} balance={total} loaded={total} demo/>
  }
  if(!await walletOwner(admin))notFound()
  const [[t],requests,rows]=await prisma.$transaction([
    prisma.$queryRaw<Record<string,string>[]>`SELECT pesos::text balance,
      coalesce(sum(delta),0)::text net,coalesce(sum(delta) FILTER(WHERE kind='load'),0)::text loaded,
      coalesce(sum(affiliate),0)::text affiliate,coalesce(sum(override),0)::text override,
      coalesce(sum(pool),0)::text pool,coalesce(sum(retained),0)::text retained
      FROM v3_city_balance LEFT JOIN v3_city_report USING(owner_id) GROUP BY pesos`,
    prisma.$queryRaw<RequestRow[]>`SELECT l.id,l.reference,l.pesos::text,approved,u.username outlet,a.username reviewer,
      to_char(l.created_at AT TIME ZONE 'Asia/Manila','YYYY-MM-DD HH24:MI') stamp,
      to_char(v.created_at AT TIME ZONE 'Asia/Manila','YYYY-MM-DD HH24:MI') reviewed
      FROM v3_city_load_requests l LEFT JOIN v3_city_reviews v USING(id) JOIN users u ON u.id=l.owner_id LEFT JOIN users a ON a.id=v.reviewer ORDER BY approved IS NULL DESC,l.created_at DESC`,
    prisma.$queryRaw<Record<string,string>[]>`SELECT to_char(j.created_at AT TIME ZONE 'Asia/Manila','YYYY-MM-DD HH24:MI') stamp,
      kind,coalesce(reference,receipt::text) ref,delta::text,balance::text
      FROM v3_city_report j LEFT JOIN v3_city_load_requests l ON l.id=j.load_id ORDER BY seq DESC LIMIT 100`
  ],{isolationLevel:'RepeatableRead'})
  const deducted=Number(t.loaded)-Number(t.balance)
  const matches=t.net===t.balance&&deducted===['affiliate','override','pool','retained'].reduce((n,k)=>n+Number(t[k]),0)
  return <Panel admin={admin} requests={requests} balance={Number(t.balance)} loaded={Number(t.loaded)}>
    {admin&&<details className={card}><summary className="cursor-pointer font-bold">Reward allocations · {matches?'Reconciled':'Review required'}</summary>
      <p className="mt-3 text-sm">Affiliate {money(t.affiliate)} · Sponsor override {money(t.override)} · Nationwide pool {money(t.pool)} · HIROMA retained {money(t.retained)}</p></details>}
    <details className={card}><summary className="cursor-pointer font-bold">Wallet transactions · Latest 100</summary>
      {!rows.length&&<p className="mt-4 text-sm">No transactions yet.</p>}
      {rows.map(r=><div className="flex flex-wrap justify-between gap-2 border-b py-3 text-sm" key={r.kind+r.ref}>
        <span className="break-all">{r.stamp} · {r.kind} · {r.ref}</span><strong>{money(r.delta)} · Balance {money(r.balance)}</strong></div>)}</details>
  </Panel>
}

type RequestRow={id:string;reference:string;pesos:string;approved:boolean|null;stamp:string;reviewer:string|null;reviewed:string|null;outlet:string}
const card='rounded-2xl border border-slate-200 bg-white p-5 shadow-sm'
function Panel({admin,requests,balance,loaded,demo,children}:{admin:boolean;requests:RequestRow[];balance:number;loaded:number;demo?:boolean;children?:React.ReactNode}){
  const pending=requests.filter(r=>r.approved===null)
  const history=requests.filter(r=>r.approved!==null)
  const amount=pending.reduce((n,r)=>n+Number(r.pesos),0)
  function row(r:RequestRow){
    return <div key={r.id} className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-100 py-4 text-sm">
      <div className="min-w-0 flex-1 basis-56 break-words"><strong>@{r.outlet}</strong><p className="text-slate-600">{r.stamp} PHT</p>
        <p className="break-all font-mono text-xs">{r.reference}</p></div>
      <strong className="text-lg">{money(r.pesos)}</strong>
      {r.approved===null&&admin?<details className="rounded-xl border px-4 py-3 open:basis-full">
        <summary className="cursor-pointer font-semibold">Review payment</summary>
        <p className="my-3 break-all">Match {money(r.pesos)} and reference {r.reference} to @{r.outlet} before approving. Decisions are final.</p>
        <LoadForm id={r.id}/></details>:<div><span className={'rounded-full px-3 py-1 text-xs font-bold '+(r.approved===null?'bg-amber-50 text-amber-900':r.approved?'bg-emerald-50 text-emerald-800':'bg-red-50 text-red-800')}>
          {r.approved===null?'Pending review':r.approved?'Approved':'Rejected'}</span>
          {r.reviewer&&<p className="mt-2 text-xs text-slate-600">@{r.reviewer} · {r.reviewed} PHT</p>}</div>}
    </div>
  }
  return <main className="mx-auto max-w-6xl space-y-5 p-4 text-[#0d2046]">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div><p className="text-xs font-bold uppercase tracking-widest text-amber-800">City distributors · Local testing only</p>
        <h1 className="my-1 text-2xl font-bold">{admin?'Load Management':'Load Wallet'}</h1>
        <p className="text-sm text-slate-600">{demo?'Practice requests only. Test credits are separate from POS and reset when the local cache is cleared.':'Tacloban POS sandbox. No real payments or payouts.'}</p></div>
      <a href={demo?'./load':'./loyalty-wallet'} className="rounded-xl border bg-white px-5 py-3 text-sm font-semibold">Refresh</a>
    </header>
    <section className="grid gap-3 sm:grid-cols-3">
      {[[admin?'Awaiting review':'Pending approval',money(amount),pending.length+' requests'],
        [admin?'Total test balance':'Available test load',money(balance),demo?'Approved requests only':'After POS deductions'],
        ['Total credited',money(loaded),requests.filter(r=>r.approved).length+' approved']].map(([label,value,note],i)=>
        <div key={label} className={i===0?'rounded-2xl bg-[#0d2046] p-5 text-white':card}>
          <p className="text-xs font-semibold uppercase tracking-wider">{label}</p>
          <strong className="my-2 block text-3xl">{value}</strong><p className="text-sm opacity-80">{note}</p></div>)}
    </section>
    <section className={card}>
      <h2 className="font-bold">{admin?'How to credit load':'Request load'}</h2>
      <p className="my-3 text-sm text-slate-600">{admin?'The City Distributor submits an amount and test reference. Match both to the test payment, then approve once. Rejected requests receive no credit.':'Enter a test amount and a unique reference such as DEMO-1001. Do not send money. Refresh after Admin approval to see your credit.'}</p>
      {!admin&&<LoadForm/>}
    </section>
    <section className={card}><h2 className="mb-3 font-bold">Pending requests · {pending.length}</h2>
      {pending.length?pending.map(row):<p className="border-t pt-5 text-sm text-slate-500">{admin?'All caught up. New City load requests will appear here.':'No requests awaiting approval.'}</p>}</section>
    <details className={card}><summary className="cursor-pointer font-bold">Review history · {history.length}</summary>
      {history.length?history.map(row):<p className="mt-3 text-sm">No decisions yet.</p>}</details>
    {children}
  </main>
}
