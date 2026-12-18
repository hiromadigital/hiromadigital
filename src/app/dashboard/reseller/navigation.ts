const links = [
  ['Main',[
    ['progress','Dashboard','📊',''],
    ['shop','Shop Products','🛒','/orders#place-order'],
    ['purchases','My Purchases','🧾','/orders/history'],
  ]],
  ['Membership',[
    ['id','Digital ID','🆔','/digital-id'],
    ['affiliate','My Affiliate Link','🔗','/affiliate-link'],
    ['referrals','My Referrals','👥','/genealogy'],
    ['wallet','My Wallet','💰','/wallet'],
  ]],
  ['Resources',[
    ['guide','How It Works','▶','/how-it-works'],
    ['help','Support Center','🛟','/support-center'],
  ]],
  ['Account',[
    ['verification','Verification (KYC)','🪪',null],
    ['settings','Settings','⚙️','/settings'],
  ]],
] as const

export function accountMenu(member:boolean,preview=false){
  return links.map(([section,entries])=>({section,items:entries
    .filter(([id,,,path])=>member?(!preview||id!=='verification'):path!==null)
    .map(([id,label,icon,path])=>({label,icon,href:member?'#'+id:'/dashboard/reseller'+path}))}))
}

export function memberSection(hash:string,preview:boolean){
  if(!preview&&hash==='notifications')return {id:hash,label:'Notifications'}
  const items=accountMenu(true,preview).flatMap(group=>group.items)
  const item=items.find(i=>i.href==='#'+hash)??items[0]
  return {id:item.href.slice(1),label:item.label}
}
