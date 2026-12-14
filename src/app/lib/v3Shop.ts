// Sample data only, kept separate from actual inventory and fulfillment.
export const outlets = ['Sogod Branch', 'Tacloban City Distributor', 'Hiroma Main']
export const ownerIds=['preview_sogod','preview_tacloban','preview_main']
export type Stock={id:string;name:string;available:number}
export function validSelection(stock:Stock[], productId:string, quantity:number) {
  const available=stock.find(p=>p.id===productId)?.available??0
  return Number.isInteger(quantity) && quantity > 0 && quantity <= available
}
export type PreviewOrder = {
  proof_at:string|null; settled:boolean; reversed:boolean
  request_id:string; scent:string; quantity:number; outlet:string; unit_price:number; created_at:string
  delivery_address:string|null;pickup_scheduled_at:string|null
  recipient_name:string|null;recipient_mobile:string|null;fulfillment_notes:string|null
  payment_method:import('./v3Checkout').Payment|null
}
