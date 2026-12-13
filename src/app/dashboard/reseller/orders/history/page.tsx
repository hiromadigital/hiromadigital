import Receipts from './Receipts'
import { redirect } from 'next/navigation'
import prisma from '@/app/lib/prisma'
import { getCurrentUser } from '@/app/lib/auth'
import { purchaseHistory } from '@/app/lib/purchaseHistory'

export default async function History({searchParams}:{searchParams:Promise<{page?:string}>}) {
  const user = await getCurrentUser()
  if (user?.role !== 'reseller') redirect('/login')
  const requested = Number((await searchParams).page)
  const page = Number.isInteger(requested) && requested > 0 && requested < 1000000 ? requested : 1
  const data = await purchaseHistory(prisma,user.id,page)
  if (!data) redirect('/dashboard/reseller/orders')
  return <Receipts data={data} page={page}/>
}
