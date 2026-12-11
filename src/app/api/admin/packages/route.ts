import { calculatePackageEconomics } from '@/app/lib/package-economics'
import { registrationPackageConfig, validateRegistrationPackage } from '@/app/lib/registrationPackageConfiguration'
import { withAdminActivity } from '@/app/lib/adminActivity'
import { createRequiredAuditLog } from '@/app/lib/auditLog'
import { NextRequest, NextResponse } from 'next/server'
import { getCurrentUser } from '@/app/lib/auth'
import prisma from '@/app/lib/prisma'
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

    const where: Record<string, unknown> = {
      ...(search && { name: { contains: search, mode: 'insensitive' } }),
      ...(active && { is_active: true }),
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
    const packagesWithCap = packages.map(p => ({
      ...p,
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
      meta: { total, page, pageSize, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
    })
  } catch (error) {
    console.error('[GET PACKAGES ERROR]', error)
    return NextResponse.json({ error: 'Something went wrong.' }, { status: 500 })
  }
}

// ── POST create package ──
export async function POST(req: NextRequest) {
  return withAdminActivity(req, async () => {
  try {
    const user = await getCurrentUser()
    if (!user || user.role !== 'admin') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const {
      name, price, direct_referral_bonus, pairing_bonus_value,
      registration_customer_price, registration_product_value,
      point_php_value,
      direct_referral_cap_enabled, daily_referral_cap, products,
    } = await req.json()
    if (!name || !price || !direct_referral_bonus || !pairing_bonus_value || !point_php_value) {
      return NextResponse.json({ error: 'All required fields must be filled.' }, { status: 400 })
    }
    const registrationConfig = registrationPackageConfig(registration_customer_price, registration_product_value)
    assertRegistrationPinFunding(price, direct_referral_bonus, pairing_bonus_value)

    let newPkg: any
    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('package-binary-product-reward-policy'))`

      newPkg = await tx.package.create({
        data: {
          ...registrationConfig,
          name: name.trim(), price, direct_referral_bonus, pairing_bonus_value,
          point_php_value: PRODUCT_BINARY_BASE_POINTS, point_reset_days: 90, is_active: true,
        },
      })

      if (products && products.length > 0) {
        await tx.packageProduct.createMany({
          data: products
            .filter((p: any) => p.product_id)
            .map((p: any) => ({ package_id: newPkg.id, product_id: p.product_id, quantity: p.quantity || 1 })),
        })
      }
      await validateRegistrationPackage(tx, newPkg.id)
      await createRequiredAuditLog(tx, {
        user_id: user.id, user_name: user.full_name, user_role: 'admin',
        activity_type: 'registration_pricing_created', category: 'admin',
        description: 'Created package registration pricing.',
        metadata: { package_id: newPkg.id, ...registrationConfig, price, direct_referral_bonus, pairing_bonus_value },
        risk_level: 'high', status: 'completed',
      })
      await tx.rank.createMany({
        data: PRODUCT_BINARY_RANK_POINTS.map((pairIncome, index) => ({
          package_id: newPkg.id,
          name: `Rank ${index + 1}`,
          sequence: index + 1,
          required_pu: PRODUCT_BINARY_DEFAULT_THRESHOLDS[index],
          pair_income: pairIncome,
        })),
      })
      await tx.$executeRaw`
        UPDATE packages
        SET daily_product_pairing_cap = ${getProductBinaryDailyCap(name)},
            product_binary_cap_enabled = true,
            direct_referral_cap_enabled = ${direct_referral_cap_enabled !== false},
            daily_referral_cap = ${Math.max(1, Number(daily_referral_cap) || 10)},
            binary_pair_cap_enabled = true,
            daily_binary_pair_cap = 10
        WHERE id::text = ${newPkg.id}
      `
      await createRequiredAuditLog(tx, {user_id:user.id,user_name:user.full_name,user_role:'admin',
        activity_type:'package_binary_cap_initialized',category:'admin',description:'New package starts with enabled 10/day cap, split 5 + 5 at 13:00 Philippine time.',
        metadata:{package_id:newPkg.id,daily_limit:10,mode:'two_sessions',first_limit:5,cutoff_minute:780},risk_level:'high',status:'completed'})


    })


    return NextResponse.json({ success: true, package: newPkg })
  } catch (error) {
    console.error('[CREATE PACKAGE ERROR]', error)
    if (error instanceof PackageFundingConfigurationError) {
      return NextResponse.json({ error: error.message }, { status: 400 })
    }
    return NextResponse.json({ error: 'Something went wrong.' }, { status: 500 })
  }

  })
}

// Package mutation deliberately lives only at /api/admin/packages/[id]. That
// handler serializes and revalidates every inbound and outbound upgrade path.
// Leaving a second collection-level PUT/PATCH would create a policy bypass.
