import type {PosQuote} from '@/app/lib/v3Pos'

export async function resolveMember(memberId:string,username?:string,qr=false){
  const id=memberId.trim().toUpperCase()
  const params=new URLSearchParams({member_id:id})
  if(qr)params.set('source','qr')
  if(username)params.set('username',username)
  const controller=new AbortController()
  const timer=setTimeout(()=>controller.abort(),20000)
  let existing:Response
  try{
    existing=await fetch('/api/city/orders/reseller-orders?'+params,{
      cache:'no-store',headers:{'x-hiroma-scan':'digital-id'},signal:controller.signal
    })
  }catch{
    throw new Error('Verification interrupted. Check your connection and retry the Member ID.')
  }finally{clearTimeout(timer)}
  if(existing.status!==404){
    const data=await existing.json().catch(()=>null)
    if(!data)throw new Error('Could not read the server response. Sign in again and retry.')
    if(existing.ok&&data.settlement===true&&data.proof){
      if(data.member_id!==id||(username&&data.username.toLowerCase()!==username.toLowerCase()))
        throw new Error('Check the Member ID and username.')
      return {kind:'member' as const,quote:data as PosQuote}
    }
    if(!existing.ok||!data.reseller||!data.scan_proof)
      throw new Error(data.error||'Member verification failed.')
    return {kind:'reseller' as const,data}
  }

  // Only a missing legacy account may proceed to the verified purchase service.
  const response=await fetch('/api/city/loyalty-pos',{
    method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({step:'lookup',lookup:id})
  })
  if(response.status===403)throw new Error('An authorized outlet owner must verify this Digital ID.')
  const quote=await response.json()
  if(!response.ok)throw new Error(quote.error||'Member verification failed.')
  if(!quote.proof||quote.member_id!==id||(username&&quote.username.toLowerCase()!==username.toLowerCase()))
    throw new Error('Check the Member ID and username.')
  return {kind:'member' as const,quote:quote as PosQuote}
}
