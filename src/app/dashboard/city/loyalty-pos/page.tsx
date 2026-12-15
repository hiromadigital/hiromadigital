import {notFound} from 'next/navigation'
import {previewOrigin,settlementOrigin} from '@/app/lib/v3Stage'
import {getCurrentUser} from '@/app/lib/auth'
import {ownerIds} from '@/app/lib/v3Shop'
import Checkout from './Checkout'

export const dynamic='force-dynamic'
export default async function Page(){
  if(!settlementOrigin()&&!previewOrigin())notFound()
  const user=await getCurrentUser()
  if(!user||user.role!=='city'||user.is_staff||user.actor_id||user.is_admin_delegate||(!settlementOrigin()&&!ownerIds.slice(0,2).includes(user.id)))notFound()
  return <Checkout settlement={!!settlementOrigin()}/>
}
