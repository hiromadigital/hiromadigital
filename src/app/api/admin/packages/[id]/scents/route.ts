import {isSingleBottle} from '@/app/lib/starterMode'
import { NextRequest,NextResponse } from 'next/server'
import {getCurrentUser} from '@/app/lib/auth'
import prisma from '@/app/lib/prisma'
import {withAdminActivity} from '@/app/lib/adminActivity'
import {createRequiredAuditLog} from '@/app/lib/auditLog'
import {getCompensationRetirement,getEditableRegistrationPackageId} from '@/app/lib/compensationRetirement'
type Context={params:Promise<{id:string}>}
async function owner(){const u=await getCurrentUser();return u?.role==='admin'&&!u.is_staff&&!u.is_admin_delegate?u:null}
async function ready(){const [s]=await prisma.$queryRaw<{ready:boolean}[]>`SELECT to_regclass('public.registration_scent_options') IS NOT NULL AS ready`;return s?.ready}
export async function GET(req:NextRequest,{params}:Context){
 if(!await owner())return NextResponse.json({error:'Unauthorized'},{status:403})
 if(!await ready())return NextResponse.json({error:'The scent-selection migration is required.'},{status:503})
 const {id}=await params
 const [options,products]=await Promise.all([prisma.$queryRaw<{product_id:string}[]>`SELECT product_id FROM registration_scent_options WHERE package_id=${id}`,prisma.product.findMany({where:{is_active:true,binary_eligible:true},select:{id:true,name:true,price:true,reseller_price:true,city_price:true,cost_price:true},orderBy:{name:'asc'}})])
 return NextResponse.json({options:options.map(p=>p.product_id),products},{headers:{'Cache-Control':'private, no-store'}})
}
export async function PUT(req:NextRequest,{params}:Context){return withAdminActivity(req,async()=>{
 const user=await owner();if(req.headers.get('origin')!==req.nextUrl.origin)return NextResponse.json({error:'A valid request origin is required.'},{status:403});if(!user)return NextResponse.json({error:'Unauthorized'},{status:403})
 if(!await ready())return NextResponse.json({error:'The scent-selection migration is required.'},{status:503})
 const {id}=await params, retirement=await getCompensationRetirement(prisma)
 if(id!==await getEditableRegistrationPackageId(prisma,retirement))return NextResponse.json({error:'Only the retained Starter registration scents can be changed.'},{status:410})
 const body=await req.json(), ids=body.product_ids
 if(!Array.isArray(ids)||ids.length>100||ids.some((v:unknown)=>typeof v!=='string'||!v||v.length>80)||new Set(ids).size!==ids.length)return NextResponse.json({error:'Choose a valid list of registration perfumes.'},{status:400})
 const products=await prisma.product.count({where:{id:{in:ids},is_active:true,binary_eligible:true}})
 if(products!==ids.length)return NextResponse.json({error:'Choose active, eligible perfumes only.'},{status:400})
 await prisma.$transaction(async tx=>{
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'registration-scents:'+id}))`
  if(await isSingleBottle(tx,id))throw new Error('Use the Starter editor to change scents.')
  await tx.$executeRaw`DELETE FROM registration_scent_options WHERE package_id=${id}`
  for(const productId of ids)await tx.$executeRaw`INSERT INTO registration_scent_options(package_id,product_id) VALUES(${id},${productId})`
  await createRequiredAuditLog(tx,{user_id:user.id,user_name:user.full_name,user_role:'admin',activity_type:'registration_scents_updated',category:'admin',description:'Updated allowed one-bottle registration scents without repricing issued PINs.',metadata:{package_id:id,product_ids:ids},risk_level:'high',status:'completed'})
 })
 return NextResponse.json({success:true})
})}
