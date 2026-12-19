export type Lookup={identifier:string}|{first:string;last:string;birthday:string;mobile:string}
export function recoveryLookup(body:Record<string,unknown>): Lookup|null {
  const field=(key:string)=>typeof body[key]==='string'?body[key].trim():''
  if(body.step==='request'){
    const identifier=field('identifier').toLowerCase().replace(/^@/,'')
    return identifier && identifier.length<=254 && !/\s/.test(identifier)?{identifier}:null
  }
  if(body.step!=='remind')return null
  const first=field('first'),last=field('last'),birthday=field('birthday')
  const mobile=field('mobile').replace(/[\s()-]/g,'').replace(/^(?:\+?63|0)/,'')
  if(!first||!last||first.length>100||last.length>100||!/^9\d{9}$/.test(mobile)||!/^\d{4}-\d{2}-\d{2}$/.test(birthday))return null
  return {first,last,birthday,mobile}
}
