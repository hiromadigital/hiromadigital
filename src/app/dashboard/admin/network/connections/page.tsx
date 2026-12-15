import {settlementOrigin} from '@/app/lib/v3Stage'
import Link from 'next/link'
import {notFound} from 'next/navigation'
import {getCurrentUser} from '@/app/lib/auth'
import prisma from '@/app/lib/prisma'
import SponsorExplorer from '@/app/components/network/SponsorExplorer'
import {canReadSponsorView} from '@/app/lib/sponsorGenealogy'

const path='/dashboard/admin/network/connections'
type Connection={id:string;username:string;full_name:string;member_id:string|null;sponsor:string|null;directs:number}

export default async function Connections({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
  const user=await getCurrentUser()
  if(!user||!canReadSponsorView(user,true))notFound()
  if(process.env.NODE_ENV!=='development'&&(!settlementOrigin(process.env,true)||user.is_staff||user.is_admin_delegate||user.actor_id))notFound()
  const [schema]=await prisma.$queryRaw<{available:boolean}[]>`
    SELECT coalesce(has_table_privilege(to_regclass('public.v3_referrals'),'SELECT'),false) AS available`
  if(!schema.available)return <main className="mx-auto max-w-5xl p-5">
    <h1 className="text-2xl font-bold">Sponsorship Network</h1>
    <p>Legacy sponsor records only. V3 connections are unavailable on this database.</p>
    <SponsorExplorer endpoint="/api/admin/network/sponsors"/>
  </main>
  const params=await searchParams
  const value=(key:string)=>typeof params[key]==='string'?params[key].trim().slice(0,100):''
  const root=value('sponsor')
  const q=value('q').replace(/^@/,'')
  const page=Math.max(1,Math.min(100000,Math.trunc(Number(value('page'))||1)))
  const link=(sponsor:string,query='',n=1)=>path+'?'+new URLSearchParams({sponsor,q:query,page:String(n)})
  const rows=await prisma.$queryRaw<Connection[]>`
    SELECT u.id,u.username,u.full_name,u.member_id,s.username AS sponsor,
      (SELECT count(*)::int FROM v3_referrals d WHERE d.sponsor_id=u.id) AS directs
    FROM users u LEFT JOIN v3_referrals r ON r.user_id=u.id
    LEFT JOIN users s ON s.id=r.sponsor_id
    WHERE (r.user_id IS NOT NULL OR EXISTS(SELECT FROM v3_referrals d WHERE d.sponsor_id=u.id))
      AND (${root}='' OR s.username=${root})
      AND strpos(lower(concat_ws(' ',u.username,u.full_name,u.member_id)),lower(${q}))>0
    ORDER BY u.username,u.id LIMIT 26 OFFSET ${(page-1)*25}`
  return <main className="mx-auto max-w-5xl space-y-5 p-5 text-[#0d2046]">
    <div><h1 className="text-2xl font-bold">Sponsorship Network</h1>
      <p className="text-sm text-slate-600">{root?'Direct referrals of @'+root:'Select a member’s referral count to explore their connections.'}</p></div>
    <form action={path} className="flex flex-wrap items-center gap-3">
      <input type="hidden" name="sponsor" value={root}/>
      <input key={root+q} name="q" aria-label="Search members" defaultValue={q} maxLength={100} placeholder="Name, username or member ID" className="min-w-0 flex-1 rounded-xl border bg-white p-3"/>
      <button className="rounded-xl bg-[#0d2046] px-5 py-3 text-white">Search</button>
      {(root||q||page>1)&&<Link href={path}>All connections</Link>}
    </form>
    <section className="overflow-x-auto rounded-2xl border bg-white">
      <table className="w-full text-left text-sm"><thead className="bg-slate-50"><tr>
        {['Member','Sponsor','Direct referrals'].map(label=><th key={label} className="p-4">{label}</th>)}
      </tr></thead><tbody>
        {rows.slice(0,25).map(m=><tr key={m.id} className="border-t">
          <td className="p-4"><strong>{m.full_name}</strong><div className="text-xs text-slate-500">@{m.username} {m.member_id}</div></td>
          <td className="p-4">{m.sponsor?<Link className="text-blue-800 hover:underline" href={link(m.sponsor)}>@{m.sponsor}</Link>:'—'}</td>
          <td className="p-4">{m.directs?<Link className="rounded-lg bg-blue-50 px-3 py-2 font-semibold text-blue-900" aria-label={'View referrals of '+m.username} href={link(m.username)}>{m.directs} →</Link>:0}</td>
        </tr>)}
      </tbody></table>
      {!rows.length&&<p className="p-6 text-center text-slate-500">No matching connections.</p>}
    </section>
    <nav className="flex gap-6">{page>1&&<Link href={link(root,q,page-1)}>← Previous</Link>}
      {rows.length>25&&<Link href={link(root,q,page+1)}>Next →</Link>}</nav>
  </main>
}
