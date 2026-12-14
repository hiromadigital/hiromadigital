import {isSingleBottle} from '@/app/lib/starterMode'
import { calculatePackageEconomics } from '@/app/lib/package-economics'
import { registrationPackageConfig, validateRegistrationPackage } from '@/app/lib/registrationPackageConfiguration'
import { withAdminActivity } from '@/app/lib/adminActivity'
import { createRequiredAuditLog } from '@/app/lib/auditLog'
import { NextRequest, NextResponse } from 'next/server'
import { getCurrentUser } from '@/app/lib/auth'
import prisma from '@/app/lib/prisma'
import { getCompensationRetirement, getEditableRegistrationPackageId } from '@/app/lib/compensationRetirement'
import { PRODUCT_BINARY_BASE_POINTS, PRODUCT_BINARY_DEFAULT_THRESHOLDS, PRODUCT_BINARY_RANK_POINTS } from '@/app/lib/productBinaryQuarter'
import { assertRegistrationPinFunding, PackageFundingConfigurationError } from '@/app/lib/packageUpgradeConfiguration'
import { getProductBinaryDailyCap } from '@/app/lib/productBinaryPlan'

// ── GET all packages ──
export async function GET(req: NextRequest) {
  try {
    const user = await getCurrentUser()
    if (!user || user.role !== 'admin') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const { searchParams } = req.nextUrl
    const page     = Math.max(1, parseInt(searchParams.get('page')     || '1'))
    const pageSize = Math.max(1, parseInt(searchParams.get('pageSize') || '15'))
    const search   = searchParams.get('search') || ''
    const active   = searchParams.get('active') === 'true'
    const retirement = await getCompensationRetirement(prisma)

    const where: Record<string, unknown> = {
      ...(search && { name: { contains: search, mode: 'insensitive' } }),
      ...(active && { is_active: true }),
      ...(active && retirement.active ? { id: retirement.registration_package_id } : {}),
    }

    const total    = await prisma.package.count({ where })
    const packages = await prisma.package.findMany({
      where,
      orderBy: { created_at: 'desc' },
      skip:    (page - 1) * pageSize,
      take:    pageSize,
      include: {
        products: {
          include: {
            product: { select: { name: true, price: true, reseller_price: true } },
          },
        },
        upgrade_paths_to: {
          orderBy: { created_at: 'asc' },
          include: {
            from_package: { select: { id: true, name: true } },
            products: {
              include: { product: { select: { id: true, name: true, price: true, reseller_price: true } } },
            },
          },
        },
      },
    })

    // Fetch daily_product_pairing_cap via raw SQL and merge
    const ids  = packages.map(p => p.id)
    let caps: {
      id: string
      daily_product_pairing_cap: number
      product_binary_cap_enabled: boolean
      direct_referral_cap_enabled: boolean
      daily_referral_cap: number
      binary_pair_cap_enabled: boolean
      daily_binary_pair_cap: number
    }[] = []

    if (ids.length > 0) {
      try {
        caps = await prisma.$queryRaw`
          SELECT id::text,
                 COALESCE(daily_product_pairing_cap, 50)::int AS daily_product_pairing_cap,
                 COALESCE(product_binary_cap_enabled, true) AS product_binary_cap_enabled,
                 COALESCE(direct_referral_cap_enabled, true) AS direct_referral_cap_enabled,
                 COALESCE(daily_referral_cap, 10)::int AS daily_referral_cap,
                 s.enabled AS binary_pair_cap_enabled,
                 s.cap AS daily_binary_pair_cap
          FROM packages CROSS JOIN LATERAL package_binary_cap_state(packages.id,'',CURRENT_TIMESTAMP) s
          WHERE id::text = ANY(${ids}::text[])
        `
      } catch (capError) {
        // Keep existing package records visible while a newly added cap migration
        // is still pending. The package rows themselves are not missing.
        console.warn('[PACKAGES CAP CONFIG FALLBACK]', capError)
        caps = packages.map((pkg) => ({
          id: pkg.id,
          daily_product_pairing_cap: 50,
          product_binary_cap_enabled: true,
          direct_referral_cap_enabled: true,
          daily_referral_cap: 10,
          binary_pair_cap_enabled: true,
          daily_binary_pair_cap: 10,
        }))
      }
    }
    const single = retirement.active && retirement.registration_package_id ? await isSingleBottle(prisma,retirement.registration_package_id) : false
    const packagesWithCap = packages.map(p => ({
      ...p,
      single_bottle_starter: single && p.id === retirement.registration_package_id,
      branch_registration_pin_reference: p.registration_customer_price != null ? calculatePackageEconomics(p.products, p, 'branch').pinAllocation : Number(p.price),
      city_registration_pin_price: p.registration_customer_price != null ? Number(p.registration_customer_price) - Number(p.registration_product_value) : Number(p.price),
      point_php_value: PRODUCT_BINARY_BASE_POINTS,
      daily_product_pairing_cap: getProductBinaryDailyCap(p.name),
      product_binary_cap_enabled: true,
      direct_referral_cap_enabled: caps.find(c => c.id === p.id)?.direct_referral_cap_enabled ?? true,
      daily_referral_cap: caps.find(c => c.id === p.id)?.daily_referral_cap ?? 10,
      binary_pair_cap_enabled: caps.find(c => c.id === p.id)?.binary_pair_cap_enabled ?? true,
      daily_binary_pair_cap: caps.find(c => c.id === p.id)?.daily_binary_pair_cap ?? 10,
    }))

    return NextResponse.json({
      packages: packagesWithCap,
      retirement: {...retirement, registration_package_id: await getEditableRegistrationPackageId(prisma, retirement)},
      meta: { total, page, pageSize, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
    })
  } catch (error) {
    console.error('[GET PACKAGES ERROR]', error)
    return NextResponse.json({ error: 'Something went wrong.' }, { status: 500 })
  }
}

// Legacy package tiers are preserved for reporting, but cannot be recreated.
export async function POST(req: NextRequest) {
  return withAdminActivity(req,async()=>{
    const user = await getCurrentUser()
    if (!user || user.role !== 'admin' || user.is_staff || user.is_admin_delegate) return NextResponse.json({error:'Admin owner access is required.'},{status:403})
    return NextResponse.json({error:'Package tier creation is retired. Edit the retained product registration package instead.'},{status:410})
  })
}
