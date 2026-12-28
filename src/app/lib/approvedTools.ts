const root='/dashboard/reseller'
const tools=new Set(['rank-advancement','payouts','payment-methods','daily-inspiration','hiro','marketing-center',
  'learning-center','learning-center/getting-started','learning-center/orders-and-earnings','support-center',
  'settings','orders'])

export function approvedToolPage(path:string){
  if(!path.startsWith(root+'/'))return false
  const page=path.slice(root.length+1)
  return tools.has(page)||/^payouts\/[a-zA-Z0-9_-]{1,80}$/.test(page)
}

export function memberDestination(path:string){
  const hash:Record<string,string>={'/wallet':'wallet','/genealogy':'referrals','/affiliate-link':'affiliate',
    '/digital-id':'id','/orders/history':'purchases','/notifications':'notifications','/how-it-works':'guide','/profile':'settings'}
  const key=path.startsWith(root+'/')?hash[path.slice(root.length)]:undefined
  return key?root+'#'+key:path
}

// Only the existing owner-scoped operations used by approved reseller pages.
// Withdrawal submission and legacy bonus operations are deliberately excluded.
const methods:Record<string,readonly string[]>={
  '/api/public/support-captcha':['GET'],
  '/api/public/support-requests':['POST'],
  '/api/starter-pickup':['GET','POST'],
  '/api/headquarters':['GET','POST'],
  '/api/v3/withdrawals':['GET','POST'],
  '/api/reseller/search':['GET'],
  '/api/reseller/rank-bonuses':['GET'],
  '/api/reseller/daily-inspiration':['GET','PATCH'],
  '/api/reseller/hiro':['GET','POST'],
  '/api/reseller/payment-policy':['GET'],
  '/api/reseller/security-pin':['GET','PATCH'],
  '/api/payment-methods':['GET','POST','DELETE'],
  '/api/reseller/wallet':['GET'],
  '/api/reseller/support-tickets':['GET'],
  '/api/reseller/orders':['GET','POST','PATCH'],
  '/api/reseller/city-distributors':['GET'],
  '/api/reseller/products':['GET'],
}
export function approvedToolApi(path:string|null,method:string|null){
  if(!path||!method)return false
  if((method==='GET'||method==='POST')&&/^\/api\/orders\/[a-zA-Z0-9_-]{1,80}\/(messages|payment)$/.test(path))return true
  if(method==='GET'&&/^\/api\/orders\/[a-zA-Z0-9_-]{1,80}$/.test(path))return true
  return methods[path]?.includes(method)===true||
    (method==='GET'&&/^\/api\/reseller\/payouts\/[a-zA-Z0-9_-]{1,80}$/.test(path))
}
