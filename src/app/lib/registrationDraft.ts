export const REGISTRATION_DRAFT_PREFIX = 'hiroma-registration-draft-v1:'
export const DRAFT_TTL_MS = 8*60*60*1000
const formFields = ['full_name','first_name','middle_name','last_name','suffix','no_middle_name','username','email','mobile','birthday','birthplace','identity_document_type']
const locationFields = ['region_code','region_name','province_code','province_name','city_muni_code','city_muni_name','barangay_code','barangay_name','street','zip_code']
function pick(value: unknown,keys:string[]) {
  const input = value && typeof value==='object' ? value as Record<string,unknown> : {}
  return Object.fromEntries(keys.filter(key=>typeof input[key]==='string'||typeof input[key]==='boolean').map(key=>[key,typeof input[key]==='string'?(input[key] as string).slice(0,500):input[key]]))
}
export function sanitizeRegistrationDraft(input:Record<string,any>,now=Date.now()) {
  return {version:1,savedAt:now,step:[1,2,3,4].includes(input.step)?input.step:1,
    form:pick(input.form,formFields),location:pick(input.location,locationFields),
    selectedProductId:typeof input.selectedProductId==='string'?input.selectedProductId.slice(0,80):'',
    pinId:typeof input.pinId==='string'?input.pinId.slice(0,80):'',
    referralInput:String(input.referralInput||'').slice(0,100),
    referralData:input.referralData?pick(input.referralData,['id','full_name','username','package','is_hiroma_node','daily_cap_reached','node_id']):null,
    selectedSlot:input.selectedSlot?pick(input.selectedSlot,['parent_node_id','position','parent_username']):null,
    pos:pick(input.pos,['id','receipt','sponsorName','upline','uplineName','position'])}
}
export function readRegistrationDraft(raw:string|null,now=Date.now()) {
  try {const data=JSON.parse(raw||'null');if(!data||data.version!==1||!Number.isFinite(data.savedAt)||now-data.savedAt>DRAFT_TTL_MS||data.savedAt>now)return null
    return sanitizeRegistrationDraft(data,data.savedAt)
  }catch{return null}
}
