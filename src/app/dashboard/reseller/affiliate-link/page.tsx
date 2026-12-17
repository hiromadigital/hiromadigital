import Link from 'next/link'
import {notFound} from 'next/navigation'
import {getCurrentUser} from '@/app/lib/auth'
import prisma from '@/app/lib/prisma'
import {findSponsor,joinOrigin} from '@/app/lib/v3Join'
import AffiliateCard from '../AffiliateCard'

export const dynamic='force-dynamic'

export default async function ReferralLink(){
  const user=await getCurrentUser()
  const origin=joinOrigin()
  if(!origin||!user||user.role!=='reseller'||user.is_staff||user.is_admin_delegate)notFound()
  const account=await prisma.user.findUnique({where:{id:user.id},select:{username:true}})
  const sponsor=account&&await findSponsor(account.username)
  if(!sponsor||sponsor.id!==user.id)notFound()
  const [row]=await prisma.$queryRaw<{directs:number}[]>`SELECT count(*)::int directs FROM v3_referrals WHERE sponsor_id=${user.id}`
  const link=origin+'/join/'+sponsor.username
  return <div className="mx-auto max-w-lg space-y-4">
    <AffiliateCard key={link} resellerInvite link={link} directs={row.directs}/>
    <Link className="block rounded-xl bg-white p-4 text-center text-sm font-semibold text-blue-950 shadow-sm" href="/dashboard/reseller/digital-id">Buying perfume? Show your Digital ID →</Link>
  </div>
}
