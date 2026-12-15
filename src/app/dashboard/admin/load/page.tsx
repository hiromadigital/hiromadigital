import Wallet from '../../LoyaltyWallet'
import LoadWallet from '@/app/components/LoadWallet'
export default function Page(){
  if(process.env.NODE_ENV==='development')return <Wallet admin={true}/>
  return <LoadWallet admin/>
}
