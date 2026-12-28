import {proposedPrices} from './v3Membership'

export function posLookup(raw:string) {
  const input=raw.trim()
  const match=input.match(/^(?:https?:\/\/[^/]+\/verify\/member\/)?(HRM-\d{4}-\d{6})$/i)
  if(match)return {member_id:match[1].toUpperCase()}
  if(/^@?[a-z0-9_.-]{2,60}$/i.test(input))return {username:input.replace(/^@/,'').toLowerCase()}
  return null
}

export function posTerms(count:number){
  return {price:count<5?proposedPrices.retail:proposedPrices.loyalty,limit:count<5?5-count:10}
}

export function resellerTerms(minimum:number,quantity=1){
  return {price:quantity<minimum?proposedPrices.loyalty:proposedPrices.reseller,minimum,limit:10}
}

export type Starter={id:string;state:string;scanned:boolean;mix:{name:string;units:number}[]}
export type PosQuote={
  starter?:Starter
  minimum?:number; reserve?:number
  settlement?:boolean; balance?:number; username:string; member_id:string; count:number; price:number; limit:number; proof:string; outlet:string
  stock:{id:string;name:string;available:number}[]
}
