import {saveStarter,starterTerms} from '@/app/lib/singleBottleStarter'
import { getCompensationRetirement, getEditableRegistrationPackageId } from '@/app/lib/compensationRetirement'
import { retiredPackageInput, updateRetainedPackage } from '@/app/lib/retiredPackageEditing'
import { registrationPackageConfig, validateRegistrationPackage } from '@/app/lib/registrationPackageConfiguration'
import { withAdminActivity } from '@/app/lib/adminActivity'
import { createRequiredAuditLog } from '@/app/lib/auditLog'
import { NextRequest, NextResponse } from 'next/server'
import { getCurrentUser } from '@/app/lib/auth'
import prisma from '@/app/lib/prisma'
import { PRODUCT_BINARY_BASE_POINTS } from '@/app/lib/productBinaryQuarter'
import { getProductBinaryDailyCap } from '@/app/lib/productBinaryPlan'
import {
  assertRegistrationPinFunding,
  assertUpgradePinFunding,
  normalizeUpgradePaths,
  PackageFundingConfigurationError,
} from '@/app/lib/packageUpgradeConfiguration'

// ── PUT update package ──
export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  return withAdminActivity(req, async () => {
  try {
    const user = await getCurrentUser()
    if (!user || user.role !== 'admin' || user.is_staff || user.is_admin_delegate) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const { id } = await params
    const retirement = await getCompensationRetirement(prisma)
    const editableId = await getEditableRegistrationPackageId(prisma, retirement)
    if (id !== editableId) return NextResponse.json({ error: 'Legacy package tiers are read-only.' }, { status: 410 })
    const body = await req.json()
    if (body?.mode === 'one-bottle') {
      if (!retirement.active || retirement.registration_package_id !== id)
        return NextResponse.json({error:'One-bottle pricing requires the registration retirement migration.'},{status:409})
      const terms = starterTerms(body.pin,body.units,body.ids,body.srp)
      await prisma.$transaction(async tx => {
        const {prior} = await saveStarter(tx,id,terms)
        await createRequiredAuditLog(tx,{user_id:user.id,user_name:user.full_name,user_role:'admin',
          activity_type:'registration_pricing_updated',category:'admin',description:'Updated one-bottle registration pricing and scents.',
          metadata:{package_id:id,previous_total:Number(prior.registration_customer_price),previous_city_retained:Number(prior.registration_product_value),
            previous_points:Number(prior.pairing_bonus_value),previous_direct:Number(prior.direct_referral_bonus),city_pin:body.pin,...terms},
          risk_level:'high',status:'completed'})
      },{isolationLevel:'Serializable'})
      return NextResponse.json({success:true})
    }
    const input = retiredPackageInput(body)
    const pkg = await prisma.$transaction(async tx => {
      const result = await updateRetainedPackage(tx,id,input)
      await createRequiredAuditLog(tx,{user_id:user.id,user_name:user.full_name,user_role:'admin',activity_type:'registration_pricing_updated',
        category:'admin',description:'Updated the retained product registration package; recruitment fields and issued PIN history are preserved.',
        metadata:{package_id:id,retirement_version:retirement.version,previous_price:Number(result.prior.price),price:input.price,...result.config},risk_level:'high',status:'completed'})
      return result.updated
    })
    return NextResponse.json({success:true,package:pkg})
  } catch (error) {
    console.error('[UPDATE PACKAGE ERROR]', error)
    if (error instanceof PackageFundingConfigurationError) {
      return NextResponse.json({ error: error.message }, { status: 400 })
    }
    return NextResponse.json({ error: 'Something went wrong.' }, { status: 500 })
  }

  })
}

// ── PATCH toggle active ──
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  return withAdminActivity(req, async () => {
  try {
    const user = await getCurrentUser()
    if (!user || user.role !== 'admin' || user.is_staff || user.is_admin_delegate) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const { id } = await params
    const { is_active } = await req.json()
    const retirement = await getCompensationRetirement(prisma)
    const editableId = await getEditableRegistrationPackageId(prisma, retirement)
    if (id !== editableId) return NextResponse.json({ error: 'Legacy package tiers are retired and cannot be activated.' }, { status: 410 })
    if (typeof is_active !== 'boolean') return NextResponse.json({ error: 'Choose a valid package status.' }, { status: 400 })

    await prisma.package.update({
      where: { id },
      data: { is_active },
    })

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('[TOGGLE PACKAGE ERROR]', error)
    return NextResponse.json({ error: 'Something went wrong.' }, { status: 500 })
  }

  })
}
