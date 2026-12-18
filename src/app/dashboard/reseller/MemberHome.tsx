'use client'
import {MemberBell,MemberInbox,useMemberAlerts} from './MemberAlerts'
import PasskeySettings from '@/app/components/security/PasskeySettings'
import Verification from './Verification'
import OutletReceipts from './OutletReceipts'
import DirectReferrals from './DirectReferrals'
import {useState,useEffect,useSyncExternalStore} from 'react'
import VerifiedBalances from './VerifiedBalances'
import EnrollmentProgress from './EnrollmentProgress'
import Activation,{type Progress} from './Activation'
import AffiliateHistory from './AffiliateHistory'
import ShopAddress,{type Destination} from './ShopAddress'
import {previewPartner} from '@/app/lib/v3Fulfillment'
import {checkoutDetails,paymentLabels,previewPayments,type Payment} from '@/app/lib/v3Checkout'
import AffiliateCard from './AffiliateCard'
import {outlets,validSelection,type Stock,type PreviewOrder} from '@/app/lib/v3Shop'
import PaymentEvidence from './PaymentEvidence'
import dynamic from 'next/dynamic'
import resellerStyles from './reseller-theme.module.css'
const ResellerDashboard=dynamic(()=>import('./ResellerDashboard'))
import {MembershipContext} from './MembershipContext'
const MemberCard = dynamic(()=>import('./digital-id/MemberCard'))
const icons:Record<string,string> = {
  progress:'📊', shop:'🛒', purchases:'🧾', id:'🆔', affiliate:'🔗',
  referrals:'👥', wallet:'💰', guide:'▶', help:'🛟', settings:'⚙️',verification:'🪪'
}

const sections: [string, [string,string], ...[string,string][]][] = [
  ['Main',['progress','My Dashboard'],['shop','Shop Products'],['purchases','My Purchases']],
  ['Membership',['id','Digital ID'],['affiliate','My Affiliate Link'],['referrals','My Referrals'],['wallet','My Wallet']],
  ['Resources',['guide','How It Works'],['help','Support Center']],
  ['Account',['verification','Verification (KYC)'],['settings','Settings']]
]
function watch(fn:()=>void){window.addEventListener('hashchange',fn);return ()=>window.removeEventListener('hashchange',fn)}
const card='rounded-2xl border border-slate-200 bg-white p-6 shadow-sm'
const action='inline-block rounded-xl bg-[#10254c] px-5 py-3 text-sm font-semibold text-white disabled:opacity-50'
const api='/api/v3/preview-orders'

function Shop({price,name,mobile,remaining}:{price:number;name:string;mobile:string;remaining:number}){
  const [recipient,setRecipient]=useState(name)
  const [phone,setPhone]=useState(mobile)
  const [notes,setNotes]=useState('')
  const [payment,setPayment]=useState<Payment|''>('')
  const [destination,setDestination]=useState<Destination>()
  const [editing,setEditing]=useState(true)
  const [schedule,setSchedule]=useState('')
  const recommended=destination?previewPartner(destination.label,destination.location):null
  const [store,setStore]=useState(0)
  const [item,setItem]=useState('')
  const [error,setError]=useState('')
  const [stock,setStock]=useState<Stock[]>()
  const [refresh,setRefresh]=useState(0)
  const selected=stock?.find(p=>p.id===item)
  const ready=!editing && !!destination && (store===2||recommended!==null)
  useEffect(()=>{
    if(!ready)return
    const controller=new AbortController()
    fetch(api+'?outlet='+encodeURIComponent(outlets[store]),{cache:'no-store',signal:controller.signal})
      .then(async r=>{if(!r.ok)throw Error();return r.json()})
      .then((rows:Stock[])=>{if(!controller.signal.aborted){setStock(rows);setItem(rows[0]?.id??'')}})
      .catch(()=>{if(!controller.signal.aborted){setStock([]);setError('Unable to load available stock. Refresh to retry.')}})
    return ()=>controller.abort()
  },[ready,store,refresh])
  const [qty,setQty]=useState(1)
  const [busy,setBusy]=useState(false)
  const [key,setKey]=useState('')
  function change(place:number,product?:string){
    if(place!==store){setPayment('');setNotes('')}
    if(!product)setStock(undefined)
    setStore(place);setItem(product??'');setQty(1);setKey('');setError('')
  }
  async function save(){
    if(!destination||editing)return
    if(!validSelection(stock??[],item,qty))return setError('Choose an available scent and quantity.')
    const mode=store===2?'payment_after_shipping_quote':payment
    const details=checkoutDetails(outlets[store],mode,recipient,phone,notes)
    if(details.error)return setError(details.error)
    const requestId=key||crypto.randomUUID()
    setKey(requestId);setBusy(true);setError('')
    try{
      const res=await fetch(api,{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({requestId,price,outlet:outlets[store],productId:item,quantity:qty,destination,
          payment:mode,name:details.recipient,mobile:details.phone,notes,
          method:store===2?'nationwide_delivery':'partner_pickup',schedule:store===2?null:schedule})})
      if(res.status===409)return setError('Stock or loyalty pricing changed. Check My Purchases and refresh your dashboard.')
      if(res.status===400)return setError((await res.json()).error)
      if(!res.ok) throw Error()
      location.hash='purchases'
    }catch{setError('Could not confirm your test order. Check My Purchases before retrying.')}
    finally{setBusy(false)}
  }
  return <fieldset disabled={busy} className={card+' space-y-6'}>
    <div className="grid gap-3 sm:grid-cols-2">{['Partner Pickup','Door-to-Door Delivery'].map((title,i)=>
      <button key={title} aria-pressed={Number(store===2)===i} onClick={()=>{
        if(Number(store===2)===i)return
        setSchedule('');change(i?2:recommended??0)
      }}
        className="rounded-xl border border-slate-200 p-4 text-left aria-pressed:border-[#10254c] aria-pressed:bg-[#10254c] aria-pressed:text-white">
        <strong>{title}</strong><span className="mt-1 block text-sm opacity-80">{i?'Shipped by Hiroma Main':'Collect at a branch or distributor'}</span>
      </button>)}</div>
    {editing||!destination?<ShopAddress delivery={store===2} initial={destination} confirm={value=>{
      setDestination(value);setEditing(false);setSchedule('')
      change(store===2?2:previewPartner(value.label,value.location)??0)
    }}/>:<>
    <div className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 p-4 text-sm">
      <div className="min-w-0 break-words"><strong>{store===2?'Delivery address':'Your location'}</strong><p>{destination.label}</p></div>
      <button className="text-blue-800" onClick={()=>setEditing(true)}>Edit</button>
    </div>
    {store!==2&&recommended===null?<p role="alert">No pickup partner matched this address. Edit your location or select Door-to-Door Delivery.</p>:<>
    {store!==2?<div className="grid gap-4 text-sm sm:grid-cols-2"><div>Pickup partner
      <strong className="mt-2 block text-base">{outlets[store]}</strong>
      <small>Matched to your area · No shipping fee</small></div>
      <label>Pickup date and time (PHT)
        <input type="datetime-local" className="mt-2 block w-full rounded-lg border p-3" value={schedule} onChange={e=>{setSchedule(e.target.value);setKey('');setError('')}}/>
        <small>15 minutes to 30 days in advance</small></label></div>:
      <div className="grid gap-4 text-sm sm:grid-cols-2">
        <label>Recipient’s full name *
          <input className="mt-2 block w-full rounded-lg border p-3" autoComplete="off" required maxLength={120} value={recipient}
            onChange={e=>{setRecipient(e.target.value);setKey('');setError('')}}/></label>
        <label>Contact number *
          <input className="mt-2 block w-full rounded-lg border p-3" type="tel" autoComplete="off" placeholder="09XX XXX XXXX" required maxLength={20} value={phone}
            onChange={e=>{setPhone(e.target.value);setKey('');setError('')}}/></label>
      </div>}
    <div><div className="mb-3 flex justify-between"><h2 className="font-bold">Choose your scent</h2>
      <button className="text-sm text-blue-800" onClick={()=>{change(store);setRefresh(n=>n+1)}}>Refresh stock</button></div>
      {!stock?<p>Checking stock at {outlets[store]}…</p>:!stock.length&&!error?<p>No scents available at {outlets[store]}.</p>:null}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{stock?.map(s=>
        <button key={s.id} aria-pressed={item===s.id} onClick={()=>change(store,s.id)}
          className="rounded-xl border border-slate-200 py-5 aria-pressed:border-amber-500 aria-pressed:bg-amber-50 disabled:opacity-40">
          <span aria-hidden className="mx-auto mb-3 mt-2 block w-9 rounded-lg bg-gradient-to-r from-slate-950 via-slate-600 to-slate-950 py-4 text-xs font-bold text-white before:mx-auto before:-mt-7 before:mb-4 before:block before:h-3 before:w-4 before:rounded-t before:bg-slate-500">HM</span>
          <strong>{s.name}</strong><span className="block text-xs">{s.available} available</span>
        </button>)}</div></div>
    {selected&&<><div className="space-y-3 text-sm">
      <h2 className="font-bold">Payment method</h2>
      {store===2?<div className="rounded-xl bg-blue-50 p-4">
        <strong>Payment after shipping quote</strong>
        <p className="mt-1">Hiroma Main confirms the courier and fee first. Review the final total before paying.</p>
      </div>:<div className="flex flex-wrap gap-3">{previewPayments[store].map(mode=>
        <label key={mode} className="flex items-center gap-2 rounded-lg border px-4 py-3">
          <input type="radio" name="payment" checked={payment===mode} onChange={()=>{setPayment(mode);setKey('');setError('')}}/>
          {paymentLabels[mode]}</label>)}</div>}
      {store!==2&&(payment==='gcash'||payment==='bank_transfer')&&<p>After placing your order, open My Purchases to submit a screenshot, reference number and payment date and time for verification.</p>}
      <label className="block">{store===2?'Landmark or delivery instructions':'Pickup notes'} (optional)
        <input className="mt-2 block w-full rounded-lg border p-3" maxLength={200} value={notes} onChange={e=>{setNotes(e.target.value);setKey('')}}/></label>
    </div>
    <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
      <label>Quantity <select className="rounded-lg border p-2" value={qty} onChange={e=>{setQty(Number(e.target.value));setKey('')}}>
        {Array.from({length:Math.min(remaining || 10,selected.available,10)},(_,i)=><option key={i}>{i+1}</option>)}</select></label>
      <div><strong>{store===2?'Subtotal':'Total'} · ₱{price} × {qty} = ₱{price*qty}</strong>
        <p className="text-xs text-slate-600">{outlets[store]}{store===2?' · Shipping fee pending':''}</p></div>
      <button disabled={store!==2&&!schedule} onClick={save} className={action}>{busy?'Placing order…':'Place Order'}</button>
    </div>
    </>}
    {remaining>0&&<p className="text-sm">Up to {remaining} more at ₱{price}. After five verified bottles, start a new order at the loyalty price.</p>}
    <p className="text-sm text-slate-600">Local preview only · No real payments or dispatch. Only verified purchases count.</p>
    {error&&<p role="alert">{error}</p>}
    </>}
    </>}
  </fieldset>
}

function History(){
  const [rows,setRows]=useState<PreviewOrder[]>()
  const [failed,setFailed]=useState(false)
  useEffect(()=>{
    fetch(api,{cache:'no-store'}).then(r=>{if(!r.ok) throw Error();return r.json()}).then(setRows).catch(()=>setFailed(true))
  },[])
  return <section className={card}>
    <h2 className="font-bold">Recent test orders</h2>
    <p className="my-3 text-sm">Up to 50 orders · Philippine time · Local preview</p>
    {failed?'Could not load orders.':!rows?'Loading…':!rows.length?'No test orders yet.':rows.map(r=>
      <article key={r.request_id} className="flex flex-wrap justify-between gap-4 border-t py-4">
        <div><strong>{r.scent} × {r.quantity}</strong><p>{r.outlet} · {r.fulfillment_notes==='In-store POS'?'In store':r.outlet===outlets[2]?'Door-to-door':'Pickup'}</p>
        <small>Ordered {new Date(r.created_at).toLocaleString('en-PH',{timeZone:'Asia/Manila'})}</small>
        {r.pickup_scheduled_at&&<p>Pickup scheduled for {new Date(r.pickup_scheduled_at).toLocaleString('en-PH',{timeZone:'Asia/Manila'})}</p>}
        {r.recipient_name&&<p>{r.recipient_name} · {r.recipient_mobile}</p>}
        {r.delivery_address&&r.outlet===outlets[2]&&<p className="break-words text-sm">Deliver to {r.delivery_address}</p>}
        {r.payment_method&&<p className="text-sm">{r.fulfillment_notes==='In-store POS'?'Cash · ₱'+r.unit_price*r.quantity:paymentLabels[r.payment_method]}</p>}
        <p className="text-sm font-semibold">{r.reversed?'Reversed':r.settled?'Verified purchase':'Awaiting payment or fulfillment verification'}</p>
        {r.fulfillment_notes&&r.fulfillment_notes!=='In-store POS'&&<p className="break-words text-sm">{r.fulfillment_notes}</p>}</div>
        <strong>₱{r.quantity*r.unit_price}</strong>
        <PaymentEvidence order={r}/>
      </article>)}
    <a className={action+' mt-5 block'} href="#shop">Shop Products</a>
  </section>
}

import UsernameBadge from '@/app/components/UsernameBadge'
export default function MemberHome({name,mobile,username,progress,logout}:{name:string;mobile:string;username:string;progress:Progress;logout:()=>void}){
  const hash=useSyncExternalStore(watch,()=>location.hash.slice(1),()=> 'progress')
  const [open,setOpen]=useState(false)
  const [verifiedUser,setVerifiedUser]=useState('')
  const v=verifiedUser===username?{...progress.v3!,emailVerified:true}:progress.v3!
  const preview=v.preview===true
  const alerts=useMemberAlerts(!preview,hash==='notifications')
  const [page,title]=!preview&&hash==='notifications'?['notifications','Notifications']:sections.flatMap(([, ...items])=>items).find(([id])=>id===hash)??sections[0][1]
  const active=progress.bottles>=progress.goal
  return <div className="min-h-screen bg-[#f0f2f8] text-[#0d2046]">
    <header className="flex items-center justify-between bg-[#010521] px-2 py-3 text-xs text-white sm:px-5 sm:text-sm">
      <button onClick={()=>setOpen(!open)} aria-expanded={open} className="md:hidden">☰ Menu</button>
      <strong className="tracking-widest md:mr-auto">HIROMA</strong>{!preview&&<MemberBell alerts={alerts} close={()=>setOpen(false)}/>}<a className="text-amber-200 md:hidden" href="#id" onClick={()=>setOpen(false)}>Digital ID</a><button className="md:ml-4" onClick={logout}>Sign out</button>
    </header>
    <div className="md:flex">
      <nav className={(open?'block':'hidden')+' bg-[#010521] px-3 pb-8 text-sm text-slate-300 md:block md:min-h-[95vh] md:w-56 md:shrink-0'}>
        {sections.map(([group,...items])=><div key={group}>
          <h2 className="px-3 pb-1 pt-5 text-xs font-semibold uppercase tracking-widest text-slate-400">{group}</h2>
          {items.filter(([id])=>!preview||id!=='verification').map(([id,label])=><a key={id} href={'#'+id} onClick={()=>setOpen(false)} aria-current={page===id?'page':undefined}
            className="flex items-center gap-3 rounded-lg px-3 py-2.5 hover:bg-white/10 aria-[current=page]:bg-white/10 aria-[current=page]:text-amber-200"><span aria-hidden="true" className="w-5 shrink-0 text-center">{icons[id]}</span>{label}</a>)}
        </div>)}
      </nav>
      <div className="min-w-0 flex-1 p-4 sm:p-8">
        {page==='id'?<MembershipContext.Provider value={progress}><MemberCard/></MembershipContext.Provider>:page==='progress'&&!preview&&v.tier==='reseller'?(
          <div className={resellerStyles.shell}>
            <ResellerDashboard key={username} member={{username,name,minimum:v.minimum!,emailVerified:!!v.emailVerified,bottles:progress.bottles,goal:progress.goal}}/>
          </div>
        ):page==='progress'?(preview?<Activation username={username} name={name} progress={progress}/>:<EnrollmentProgress name={name} username={username} progress={{...progress,v3:v}}/>):<div className="mx-auto max-w-4xl space-y-5">
          <p className="text-xs font-semibold uppercase tracking-widest text-slate-500">{preview?'V3 local preview':'HIROMA DIGITAL'}</p><UsernameBadge username={username}/>
          <h1 className="text-2xl font-bold">{title}</h1>
          {!preview&&page==='verification'&&<Verification onVerified={()=>setVerifiedUser(username)}/>}
          {page==='notifications'&&<MemberInbox alerts={alerts}/>}
          {page==='guide'&&<section className="overflow-hidden rounded-3xl bg-[#091934] text-white shadow-lg">
            <video className="aspect-video w-full bg-black" controls playsInline preload="none"
              aria-label="HIROMA loyalty member guide" poster="/loyalty-guide.jpg" src="/loyalty-guide.mp4">
              <track kind="captions" srcLang="en" label="English" src="/loyalty-guide.vtt"/>
            </video>
            <div className="space-y-2 p-5 text-sm">
              <a className="font-semibold text-amber-200 underline" href="/loyalty-guide.mp4">Open video in full window</a> · English · 4:32
              <p className="text-slate-200">The video shows sample orders and proposed rewards. Earnings are not guaranteed. Check My Wallet for actual credits.</p>
              {!preview&&<p>Online ordering is not yet available. Contact your HIROMA outlet to buy.</p>}
            </div>
          </section>}
          {!preview&&page==='shop'&&<section className={card}>Online ordering is not yet available. Contact your HIROMA outlet for product availability.</section>}
          {!preview&&page==='purchases'&&<OutletReceipts/>}
          {!preview&&page==='wallet'&&<><VerifiedBalances wallet/><a className={action} href="#verification">Verify email and identity →</a></>}
          {preview&&page==='shop'&&(v.tier==='dealer'?<p>Dealer wholesale checkout is unavailable in this preview.</p>:<Shop key={progress.bottles+'-'+v.tier} remaining={Math.max(0,progress.goal-progress.bottles)} name={name} mobile={mobile} price={v.tier==='reseller'?v.reseller:active?v.loyalty:v.retail}/>)}
          {preview&&page==='purchases'&&<History/>}
          {page==='affiliate'&&<AffiliateCard {...v}/>}

          {!preview&&page==='referrals'&&<DirectReferrals/>}
          {preview&&page==='referrals'&&<section className={card}><strong className="block text-4xl">{v.directs}</strong>Direct registrations<p className="mt-4"><a href="#affiliate">Share my affiliate link →</a></p></section>}
          {preview&&(page==='referrals'||page==='wallet')&&<AffiliateHistory/>}
          {page==='guide'&&<section className={card}>{(preview?[
            ['How do I qualify for loyalty pricing?', 'Five verified bottles unlock ₱'+v.loyalty+' from bottle six. Payment and fulfillment must both be confirmed.'],
            ['When do I earn affiliate rewards?', 'Earn ₱50 for each of your direct referral’s first five verified ₱249 bottles, up to ₱250 per buyer. Your own purchases unlock your balance at five bottles.'],
            ['What happens from bottle six?', 'Each qualifying repeat bottle earns the original sponsor ₱10 and adds ₱10 to the nationwide pool. A reseller upgrade preserves sponsorship. Wholesale orders are excluded pending review.'],
            ['How do I order?', 'Choose a pickup partner or delivery from Hiroma Main. Select an available scent and quantity.'],
            ['Can I share my link now?', 'Yes. Your sponsor link is available immediately. Registration earns no commission.']
          ]:[
            ['How does loyalty pricing work?', 'Your first five verified bottles count toward loyalty membership. The loyalty price is ₱'+v.loyalty+' starting with bottle six.'],
            ['Which QR code should I use?', 'Show your Digital ID to verify membership. Share the QR code under My Affiliate Link for registration.'],
            ['Can I share my link now?', 'Yes. Check My Referrals for your direct registration count. Registration alone earns no commission.']
          ]).map(([q,a])=><details key={q} className="border-b py-4"><summary className="cursor-pointer font-semibold">{q}</summary><p className="mt-3">{a}</p></details>)}</section>}
          {page==='help'&&<section className={card}>Missing a stamp? Check that payment and delivery are confirmed. Keep your receipt and contact the selling outlet. Never share your password.<p className="mt-5">{preview?<a href="#purchases">View purchase history →</a>:<a className="underline" href="/support">Contact support →</a>}</p></section>}
          {!preview&&page==='settings'&&<>
            <PasskeySettings/>
            <a className="block rounded-2xl border border-slate-200 bg-white p-5 font-semibold" href="#verification">{v.emailVerified?'Email verified · View ID verification':'Verify your email and ID'} →</a>
          </>}
          {page==='settings'&&<section className={card}><strong>{name}</strong><p>@{username} · {v.tier==='reseller'?'Business Reseller':active?'Loyalty Member':'Registered Member'}</p><p className="my-4">{preview?'Profile changes are disabled in this preview.':'Contact support if your account details need updating.'}</p><button onClick={logout} className={action}>Sign out</button></section>}
        </div>}
      </div>
    </div>
  </div>
}
