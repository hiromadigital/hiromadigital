import {createHash} from 'node:crypto'
import sharp from 'sharp'
import {getCurrentUser} from '@/app/lib/auth'
import prisma from '@/app/lib/prisma'
import {previewOrigin} from '@/app/lib/v3Stage'

export async function PUT(req:Request){
  const origin=previewOrigin()
  if(!origin||req.headers.get('origin')!==origin)return new Response(null,{status:403})
  const user=await getCurrentUser()
  if(!user?.id.startsWith('v3_')||user.role!=='reseller'||user.is_staff)return new Response(null,{status:403})
  const invalid=(error:string)=>Response.json({error},{status:400})
  const max=5242880
  const size=Number(req.headers.get('content-length'))
  if(!size||size>max+16384)return invalid('Upload one screenshot up to 5 MB.')
  const form=await req.formData().catch(()=>null)
  const image=form?.get('image'),id=String(form?.get('id')),time=String(form?.get('paid'))
  const ref=String(form?.get('reference')??'').trim().toUpperCase().replace(/[ -]/g,'')
  if(!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)||!/^[A-Z0-9]{6,40}$/.test(ref))
    return invalid('Enter the payment reference using 6 to 40 letters or digits.')
  const paid=new Date(time+':00+08:00')
  if(!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(time)||!Number.isFinite(+paid)||+paid>Date.now()||
    new Date(+paid+28800000).toISOString().slice(0,16)!==time)return invalid('Check the payment date and time in the Philippines.')
  if(!(image instanceof File)||image.size>max||!image.size)return invalid('Choose a screenshot up to 5 MB.')
  const [order]=await prisma.$queryRaw<{created_at:Date}[]>`
    SELECT created_at FROM v3_preview_orders WHERE member_id=${user.id} AND request_id=${id}::uuid
      AND payment_method IN ('gcash','bank_transfer')`
  if(!order||+paid+60000<=+order.created_at)return invalid('Check the order and enter a payment time on or after checkout.')
  let screenshot:Buffer
  try{
    const input=sharp(Buffer.from(await image.arrayBuffer()),{limitInputPixels:16000000})
    const meta=await input.metadata()
    if(!['png','jpeg','webp'].includes(meta.format)||meta.pages && meta.pages>1)throw Error()
    screenshot=await input.rotate().webp({quality:94}).toBuffer()
    if(screenshot.length>max)throw Error()
  }catch{return invalid('Use a valid PNG, JPEG or WebP screenshot up to 5 MB.')}
  const digest=createHash('sha256').update(screenshot).digest('hex')
  const added=await prisma.$executeRaw`
    INSERT INTO v3_preview_proofs(member_id,request_id,reference,paid_at,screenshot,digest)
    SELECT member_id,request_id,${ref},${paid},${screenshot},${digest} FROM v3_preview_orders o
    WHERE member_id=${user.id} AND request_id=${id}::uuid AND payment_method IN ('gcash','bank_transfer')
    AND NOT EXISTS(SELECT FROM v3_preview_receipts r WHERE r.member_id=o.member_id AND r.request_id=o.request_id)
    ON CONFLICT DO NOTHING`
  if(!added)return invalid('Check My Purchases. This order is closed or the payment proof was already submitted.')
  return new Response(null,{status:204})
}
