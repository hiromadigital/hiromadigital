import {recommendFulfillmentDistributor} from './orderSecurity'
import {outlets} from './v3Shop'

export const blankAddress={region:'',province:'',city:'',barangay:'',street:'',zip:''}
export type Address=typeof blankAddress
export function formatAddress(input:unknown){
  if(!input||typeof input!=='object')return ''
  const a=input as Address
  for(const k of Object.keys(blankAddress) as (keyof Address)[]){
    if(typeof a[k]!=='string'||a[k].length>100||!a[k].trim()||/[\r\n]/.test(a[k])) return ''
  }
  if(!/^\d{4}$/.test(a.zip))return ''
  return [a.street,a.barangay,a.city,a.province==='DIRECT'?'':a.province,a.region,a.zip].map(x=>x.trim()).filter(Boolean).join(', ')
}

const partners=[
  {id:'0',full_name:outlets[0],province_name:'Southern Leyte',city_muni_name:'Sogod',coverage_area:'Sogod Southern Leyte'},
  {id:'1',full_name:outlets[1],province_name:'Leyte',city_muni_name:'Tacloban',coverage_area:'Tacloban Leyte'}
]
export function previewPartner(address:string,location?:Address){
  const result=recommendFulfillmentDistributor(partners,'',{
    address,province:location?.province.trim(),
    city:location?.city.trim().replace(/^City of | City$/gi,'')
  })
  return result?Number(result.distributor.id):null
}
