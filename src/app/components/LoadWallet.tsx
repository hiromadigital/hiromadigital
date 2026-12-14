'use client'
import {useState,useEffect,useCallback,useRef} from 'react'

type Row={id:string;created_at:string;status?:string;reference:string;amount:number;outlet:string;username:string;actor?:string;member?:string;balance:number;order_id?:string;products?:string;bottles:number;progress:number;goal:number;reviewed_at?:string}
type Report={rate:number;low:{username:string}[];totals:{credits:number;spent:number;balance:number;pending:number};rows:Row[];more:boolean;methods:{type:string;bank_name:string;account_name:string;account_number:string}[]}
const money=(n:number)=>'₱'+n.toLocaleString('en-PH')
const time=(t:string)=>new Date(t).toLocaleString('en-PH',{timeZone:'Asia/Manila',dateStyle:'medium',timeStyle:'short'})
const primary='rounded-xl bg-[#0d1b3e] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50'
const input='mt-1 w-full rounded-lg border border-slate-300 bg-slate-50 p-2.5 text-sm'

function downloadPage(rows:Row[],page:number){
  const fields=['Date (UTC)','Outlet','Reference','Cashier or reviewer','Member','Products','Amount (PHP)','Balance (PHP)','Order']
  const values=rows.map(r=>[r.created_at,r.username,r.reference,r.actor,r.member,r.products,r.amount,r.balance,r.order_id])
  const csv=[fields,...values].map(row=>row.map(value=>{
    if(typeof value==='number') return String(value)
    const cell=String(value??'').replace(/[\r\n\t]/g,' ').replaceAll('"','""')
    return '"'+(/^\s*[=+@-]/.test(cell)?"'":"")+cell+'"'
  }).join(',')).join('\r\n')
  const url=URL.createObjectURL(new Blob(['\uFEFF',csv],{type:'text/csv;charset=utf-8'}))
  const a=document.createElement('a')
  a.href=url
  a.download='hiroma-load-page-'+page+'.csv'
  a.click()
  setTimeout(()=>URL.revokeObjectURL(url),1000)
}

export default function LoadWallet({admin=false}:{admin?:boolean}){
  const [report,setReport]=useState<Report>()
  const [requests,setRequests]=useState(false)
  const [page,setPage]=useState(1)
  const [refresh,setRefresh]=useState(0)
  const [message,setMessage]=useState('')
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const [review,setReview]=useState<Row>()
  const [ticket,setTicket]=useState('')
  const modal=useRef<HTMLDialogElement>(null)
  const url=admin?'/api/admin/load':'/api/city/load'
  const reload=useCallback(()=>{setReport(undefined);setRefresh(v=>v+1)},[])
  useEffect(()=>{
    const controller=new AbortController()
    fetch(url+'?tab='+(requests?'requests':'ledger')+'&page='+page,{cache:'no-store',signal:controller.signal})
      .then(async res=>{const data=await res.json();if(!res.ok)throw Error(data.error);if(controller.signal.aborted)return
        setReport(data)
        if(!admin && window.location.hash==='#purchase' && !modal.current?.open){
          window.history.replaceState(window.history.state,'',window.location.pathname+window.location.search)
          open()
        }
      })
      .catch(()=>{if(!controller.signal.aborted)setMessage('Unable to load this wallet. Check owner access and refresh.')})
    return ()=>controller.abort()
  },[url,requests,page,refresh,admin])
  function open(row?:Row){
    setError('');setReview(row);setTicket(row?.id??crypto.randomUUID());modal.current?.showModal()
  }
  const t=report?.totals
  return <section className="mx-auto max-w-6xl space-y-5 text-[#0d1b3e]">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div><h1 className="text-xl font-bold">{admin?'Load Management':'Load Wallet'}</h1>
      <p className="text-sm text-slate-500">City Distributor · ₱{report?.rate ?? "…"} per activation bottle after registration</p></div>
      <div className="flex gap-3"><button onClick={reload} className="text-sm">Refresh</button>
      {!admin&&<button disabled={!report} className={primary} onClick={()=>open()}>Purchase load</button>}</div>
    </header>
    {message&&<p role="status" className="rounded-xl bg-amber-50 p-3 text-sm">{message}</p>}
    {t&&<div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
      {[[admin?'Outstanding prepaid load':'Available load',t.balance,admin?'All City wallets':Math.floor(t.balance/report!.rate)+' activation bottles'],
        ['Verified payments',t.credits,'Total load purchased'],['Consumed load',t.spent,'Activation purchases only']].map(([label,value,detail],i)=>
        <div key={label} className={'rounded-2xl border-t-2 border-[#c9a84c] p-5 shadow-sm '+(i?'bg-white':'bg-[#0d1b3e] text-white')}>
          <div className="text-xs font-semibold uppercase tracking-wide">{label}</div>
          <strong className="my-2 block text-2xl">{money(Number(value))}</strong><span className="text-xs opacity-80">{detail}</span>
        </div>)}
    </div>}
    {t&&t.credits-t.spent!==t.balance&&<p role="alert">Balances need reconciliation. Contact Hiroma before processing payments.</p>}
    {admin&&report&&report.low.length>0&&<details className="text-sm text-amber-900">
      <summary className="cursor-pointer">Below ₱{report.rate} · {report.low.length>20?'20+':report.low.length} City wallets</summary>
      <p className="mt-2">{report.low.slice(0,20).map(r=>'@'+r.username).join(' · ')}</p>
    </details>}
    {!admin&&t&&t.balance<report!.rate&&<p className="text-sm text-amber-800">Low load. Add at least ₱{report!.rate-t.balance} before accepting an activation purchase.</p>}
    <div className="rounded-2xl bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 pb-3 text-sm">
        {['Transactions','Payment requests'].map((name,i)=><button key={name} aria-pressed={requests===!!i} className={requests===!!i?primary:'px-2'} onClick={()=>{setRequests(!!i);setPage(1);reload()}}>{name}{i&&t?.pending?' · '+t.pending+' pending':''}</button>)}
        {!requests&&!!report?.rows.length&&<button className="text-xs font-semibold" onClick={()=>downloadPage(report.rows,page)}>Download page (CSV)</button>}
        <span className="ml-auto text-xs text-slate-500">Philippine time</span>
      </div>
      {!report?<p className="p-6 text-sm">{message?'Refresh to retry.':'Loading…'}</p>:!report.rows.length?<p className="p-8 text-center text-sm text-slate-500">No entries on this page.</p>:report.rows.map(r=>
        <details key={r.id} className="border-b border-slate-100 py-3 text-sm">
          <summary className="cursor-pointer"><span className="inline-flex w-[92%] flex-wrap justify-between gap-2 align-middle">
            <span><b>{admin?r.outlet:r.status?'Load request':r.amount>0?'Load credited':'Activation purchase'}</b>
              <span className="block text-xs text-slate-500">{time(r.created_at)} · {r.status??(r.amount>0?'Credit':'Debit')}</span></span>
            <strong className={r.amount<0?'text-slate-700':'text-emerald-700'}>{money(r.amount)}</strong>
          </span></summary>
          <div className="mt-3 space-y-2 break-words rounded-xl bg-slate-50 p-4 text-sm">
            <p>{r.outlet} · @{r.username}</p>
            <p>Reference · {r.reference}</p>
            {r.actor&&<p>{r.order_id?'Cashier':'Reviewed by'} · @{r.actor} {r.reviewed_at&&time(r.reviewed_at)}</p>}
            {r.order_id&&<><p>Member · @{r.member} · {r.products}</p><p>Progress · {r.progress-r.bottles}/{r.goal} → {r.progress}/{r.goal}</p><p>Order ID · {r.order_id}</p></>}
            {!requests&&<p>Wallet · {money(r.balance-r.amount)} → {money(r.balance)}</p>}
            {admin&&r.status==='pending'&&<button className={primary} onClick={()=>open(r)}>Review payment</button>}
          </div>
        </details>)}
      <div className="mt-4 flex justify-between text-xs"><button disabled={page===1} className="disabled:opacity-40" onClick={()=>{setPage(page-1);reload()}}>Previous</button>Page {page}<button disabled={!report?.more} className="disabled:opacity-40" onClick={()=>{setPage(page+1);reload()}}>Next</button></div>
    </div>
    <dialog ref={modal} onCancel={e=>{if(busy)e.preventDefault()}} className="m-auto w-[min(94vw,440px)] rounded-2xl p-6 text-[#0d1b3e] backdrop:bg-slate-950/50">
      <form key={ticket} className="space-y-4 text-sm" onSubmit={async e=>{
        e.preventDefault()
        if(busy)return
        const form=new FormData(e.currentTarget)
        const action=admin?String(form.get('decision')):'request'
        setBusy(true);setError('')
        try{
          const res=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
            id:ticket,action,amount:Number(form.get('amount')),reference:form.get('reference'),securityPin:form.get('securityPin')
          })})
          const data=await res.json()
          if(!res.ok){setError(data.error);return}
          modal.current?.close();setTicket('');setMessage(data.message);setRequests(true);setPage(1);reload()
        }catch{setError('Result unknown. Close and refresh payment requests before trying again.')}
        finally{setBusy(false)}
      }}>
        <h2 className="text-lg font-bold">{admin?'Verify payment':'Purchase load'}</h2>
        {admin?<><p>{review?.outlet} · @{review?.username} · {money(review?.amount??0)}</p>
          <p>Reference · {review?.reference}</p><p>Check the deposit in the company account. Confirm the payer, amount and official reference before crediting load.</p>
          <select aria-label="Decision" className={input} name="decision" required defaultValue=""><option value="" disabled>Choose decision</option><option value="approved">Payment verified · Approve</option><option value="rejected">Reject without credit</option></select></>
        :<><p>Pay Hiroma first, then submit the payment reference. Load becomes available after Admin verification.</p>
          {report?.methods.map((m,i)=><p className="rounded-lg bg-slate-50 p-3" key={i}>{m.bank_name||m.type} · {m.account_name} · {m.account_number}</p>)}
          {!report?.methods.length&&<p>Contact Hiroma for official payment instructions.</p>}</>}
        <label className="block">Amount in pesos · multiples of 50<input className={input} required name="amount" type="number" min="50" max="1000000" step="50"/></label>
        <label className="block">Official payment reference<input className={input} required name="reference" maxLength={80}/></label>
        {admin&&<label className="block">Security PIN<input className={input} required type="password" name="securityPin" inputMode="numeric" autoComplete="off" pattern="[0-9]{6}"/></label>}
        {error&&<p role="alert" className="text-red-700">{error}</p>}
        <div className="flex justify-end gap-5"><button type="button" disabled={busy} onClick={()=>{modal.current?.close();setTicket('')}}>Close</button><button disabled={busy} className={primary}>{busy?'Saving…':admin?'Confirm decision':'Submit payment'}</button></div>
      </form>
    </dialog>
  </section>
}
