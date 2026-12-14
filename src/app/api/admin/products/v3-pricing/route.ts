import { NextRequest, NextResponse } from 'next/server'
import { latestDraft as latest } from '@/app/lib/v3MembershipStore'
import { getCurrentUser } from '@/app/lib/auth'
import prisma from '@/app/lib/prisma'
import { withAdminActivity } from '@/app/lib/adminActivity'
import { createRequiredAuditLog, getClientInfo } from '@/app/lib/auditLog'
import { verifyResellerSecurityPin, isSensitiveResellerPinAccepted, getSensitiveResellerPinFailure } from '@/app/lib/resellerSecurityPin'
import { validPrices, type Prices } from '@/app/lib/v3Membership'

async function owner() {
  const u = await getCurrentUser()
  return u?.role === 'admin' && !u.is_staff && !u.is_admin_delegate &&
    (!u.actor_id || u.actor_id === u.id) ? u : null
}
const error = (message:string, status:number) => NextResponse.json({error:message},{status})
async function ready() {
  const [state] = await prisma.$queryRaw<{ok:boolean}[]>`SELECT to_regclass('public.v3_price_drafts') IS NOT NULL AS ok`
  return state.ok
}

export async function GET(req:NextRequest) {
  if (!await owner()) return error('Only the admin owner can review V3 pricing.',403)
  const id = req.nextUrl.searchParams.get('id')
  if (!id || !await prisma.product.findFirst({where:{id,type:'physical'},select:{id:true}}))
    return error('Select a physical product.',404)
  const enabled = await ready()
  return NextResponse.json({enabled,draft:enabled ? await latest(prisma,id) : null},
    {headers:{'Cache-Control':'private, no-store'}})
}

export async function POST(req:NextRequest) {
  const user = await owner()
  if (!user || req.headers.get('origin') !== req.nextUrl.origin) return error('Owner access required.',403)
  if (!await ready()) return error('V3 pricing is in preview mode.',409)
  return withAdminActivity(req, async () => {
    const body = await req.json().catch(()=>null)
    if (!body || typeof body.id !== 'string' || !Number.isSafeInteger(body.revision) ||
        body.revision < 0 || !validPrices(body.prices) || typeof body.securityPin !== 'string')
      return error('Review the price ladder and Security PIN.',400)
    const verified = await verifyResellerSecurityPin(user.id,body.securityPin)
    if (!isSensitiveResellerPinAccepted(verified)) {
      const failure = getSensitiveResellerPinFailure(verified)
      return error(failure.error,failure.status)
    }
    const p:Prices = body.prices
    const id:string = body.id
    const revision = await prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('v3-draft:' || ${id}::text))`
      if (!await tx.product.findFirst({where:{id,type:'physical'},select:{id:true}})) return null
      const before = await latest(tx,id)
      if ((before?.revision ?? 0) !== body.revision) return null
      const next = body.revision + 1
      await tx.$executeRaw`INSERT INTO public.v3_price_drafts
        (product_id,revision,retail,loyalty,reseller,dealer,city,cost,created_by)
        VALUES (${id},${next},${p.retail},${p.loyalty},${p.reseller},${p.dealer},${p.city},${p.cost},${user.id})`
      await createRequiredAuditLog(tx,{user_id:user.id,user_name:user.full_name,user_role:'admin',
        activity_type:'v3_price_draft_created',category:'product',description:'Saved a V3 product price draft.',
        metadata:{target_id:id,before,after:{...p,revision:next}},status:'completed',...getClientInfo(req)})
      return next
    })
    return revision ? NextResponse.json({revision}) : error('Product or draft changed. Reopen it to review.',409)
  })
}
