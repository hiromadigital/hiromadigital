import {mobileNumber} from './v3JoinRules'
import {outlets} from './v3Shop'

export const paymentLabels={
  cash_on_pickup:'Cash on Pickup',
  gcash:'GCash',
  bank_transfer:'Bank Transfer',
  payment_after_shipping_quote:'Payment after shipping quote'
}
export type Payment=keyof typeof paymentLabels
// Local examples only. Live checkout must read seller-approved payment methods.
export const previewPayments:readonly Payment[][]=[
  ['cash_on_pickup','gcash'],
  ['gcash','bank_transfer'],
  ['payment_after_shipping_quote']
]

export function checkoutDetails(outlet:string, payment:unknown, name:unknown, mobile:unknown, notes:unknown){
  const index=outlets.indexOf(outlet)
  if(!previewPayments[index]?.includes(payment as Payment))return {error:'Choose a payment method available at this outlet.'}
  const delivery=index===2
  const recipient=delivery&&typeof name==='string'?name.trim().replace(/\s+/g,' '):''
  const phone=delivery&&typeof mobile==='string'?mobileNumber(mobile.trim()):''
  if(delivery && (recipient.length>120 || !/^\p{L}[\p{L}\p{M} .’'-]* \p{L}[\p{L}\p{M} .’'-]*$/u.test(recipient)))
    return {error:'Enter the recipient’s first and last name.'}
  if(delivery&&!phone)return {error:'Enter a valid Philippine mobile number for the recipient.'}
  if(typeof notes!=='string'||notes.length>200)return {error:'Keep order notes within 200 characters.'}
  return {payment:payment as Payment,recipient:recipient||null,phone:phone||null,notes:notes.trim()||null}
}
