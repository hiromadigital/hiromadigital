import Rewards,{type Filters} from '../Rewards'
export default function Page({searchParams}:{searchParams:Filters}){
  return <Rewards pool={false} searchParams={searchParams}/>
}
