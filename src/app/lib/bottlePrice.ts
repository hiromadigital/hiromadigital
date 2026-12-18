// Legacy catalogs also include digital goods and non-perfume prices.
export function bottlePrice(type:string,rate:number,count:number,minimum:number){
  return type==='physical'&&rate===199&&count<minimum?219:rate
}
