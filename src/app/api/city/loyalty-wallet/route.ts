import {postLoad} from '@/app/lib/v3CityWallet'
export async function POST(req:Request){return postLoad(req,false)}
