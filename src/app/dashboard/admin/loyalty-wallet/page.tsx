import PilotLoad from '../../PilotLoad'
import Review from './Review'
import {settlementOrigin} from '@/app/lib/v3Stage'
import Wallet from '../../LoyaltyWallet'
export const dynamic='force-dynamic'
export default function Page(){return settlementOrigin()?<><PilotLoad admin/><Review/></>:<Wallet admin={true}/>}
