import {ensureHQProduct} from '@/app/lib/headquarters'
import {pricingIssue} from '@/app/lib/catalogRules'
import {verifyResellerSecurityPin,isSensitiveResellerPinAccepted,getSensitiveResellerPinFailure} from '@/app/lib/resellerSecurityPin'
import {validateRegistrationPackage} from '@/app/lib/registrationPackageConfiguration'
import { withAdminActivity } from '@/app/lib/adminActivity'
import { NextRequest, NextResponse } from 'next/server'
import { Prisma } from '@prisma/client'
import { createRequiredAuditLog, getClientInfo } from '@/app/lib/auditLog'
import { getCurrentUser } from '@/app/lib/auth'
import prisma from '@/app/lib/prisma'

class PriceConflict extends Error {}

async function starterIds(db:Pick<Prisma.TransactionClient,'$queryRaw'>) {
  const [schema]=await db.$queryRaw<{ready:boolean}[]>`SELECT to_regprocedure('public.starter_prices()') IS NOT NULL AS ready`
  if(!schema.ready) return []
  return db.$queryRaw<{id:string;package_id:string}[]>`
    SELECT s.product_id id,s.package_id FROM registration_scent_options s
    JOIN packages k ON k.id=s.package_id WHERE k.single_bottle_starter ORDER BY s.product_id`
}

function normalizedBarcode(value: unknown) {
  if (typeof value !== 'string' || !value.trim()) return null
  const barcode = value.trim().toUpperCase()
  return /^[A-Z0-9][A-Z0-9._-]{3,63}$/.test(barcode) ? barcode : undefined
}

export async function GET(req: NextRequest) {
  try {
    const user = await getCurrentUser()
    if (!user || user.role !== 'admin') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const { searchParams } = req.nextUrl
    const search   = searchParams.get('search') || ''
    const type     = searchParams.get('type')   || 'all'
    const page     = Math.max(1, parseInt(searchParams.get('page')     || '1'))
    const pageSize = Math.max(1, parseInt(searchParams.get('pageSize') || '15'))

    const where: Record<string, unknown> = {
      ...(type !== 'all' && { type }),
      ...(search && {
        OR: [
          { name:        { contains: search, mode: 'insensitive' } },
          { description: { contains: search, mode: 'insensitive' } },
        ],
      }),
    }

    const [total, products, summary] = await Promise.all([
      prisma.product.count({ where }),
      prisma.product.findMany({
        where,
        orderBy: { created_at: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      prisma.product.groupBy({
        by: ['type', 'is_active'],
        _count: { id: true },
      }),
    ])

    const stats = { total: 0, physical: 0, digital: 0, active: 0, inactive: 0 }
    for (const row of summary) {
      stats.total    += row._count.id
      if (row.type === 'physical') stats.physical += row._count.id
      if (row.type === 'digital')  stats.digital  += row._count.id
      if (row.is_active)           stats.active   += row._count.id
      else                         stats.inactive += row._count.id
    }

    // Fetch pu_value and binary_eligible via raw SQL
    const productIds = products.map(p => p.id)
    const puData = productIds.length > 0
      ? await prisma.$queryRaw<{ id: string; pu_value: number; binary_eligible: boolean }[]>`
          SELECT id::text, pu_value, binary_eligible FROM products WHERE id::text = ANY(${productIds}::text[])`
      : []
    const puMap = new Map(puData.map(p => [p.id, p]))

    const linked=await starterIds(prisma)
    const productsWithPU = products.map(p => ({
      ...p,
      starter_ids: linked.some(row=>row.id===p.id) ? linked.map(row=>row.id) : [],
      pu_value:        puMap.get(p.id)?.pu_value        ?? 0,
      binary_eligible: puMap.get(p.id)?.binary_eligible ?? true,
    }))

    return NextResponse.json({
      products: productsWithPU, stats,
      meta: { total, page, pageSize, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
    })
  } catch (error) {
    console.error('[GET PRODUCTS ERROR]', error)
    return NextResponse.json({ error: 'Something went wrong.' }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  return withAdminActivity(req, async () => {
  try {
    const user = await getCurrentUser()
    if (!user || user.role !== 'admin') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const {
      name, description, type, image_url, barcode,
      srp, cost_price,
      regional_price, provincial_price, city_price, branch_price, reseller_price,
      pu_value, binary_eligible,
    } = await req.json()

    if (!name || !reseller_price || !srp) {
      return NextResponse.json({ error: 'Name, reseller price and SRP are required.' }, { status: 400 })
    }
    const officialBarcode = normalizedBarcode(barcode)
    if (officialBarcode === undefined) return NextResponse.json({ error: 'Barcode must be 4–64 letters, numbers, dots, dashes, or underscores.' }, { status: 400 })

    const product = await prisma.$transaction(async (tx) => {
      const before = null;
    const result = await tx.product.create({
      data: {
        name:             name.trim(),
        barcode:          officialBarcode,
        description:      description?.trim() || null,
        type:             type || 'physical',
        price:            parseFloat(srp),
        cost_price:       parseFloat(cost_price       || 0),
        regional_price:   parseFloat(regional_price   || 0),
        provincial_price: parseFloat(provincial_price || 0),
        city_price:       parseFloat(city_price       || 0),
        branch_price:     parseFloat(branch_price     || cost_price || 0),
        reseller_price:   parseFloat(reseller_price),
        image_url:        image_url?.trim() || null,
        is_active:        true,
      },
    })

    // Set pu_value and binary_eligible via raw SQL
    const puVal  = pu_value != null ? parseInt(pu_value) : 0
    const binVal = binary_eligible !== false
    await tx.$executeRaw`UPDATE products SET pu_value = ${puVal}::int, binary_eligible = ${binVal}::boolean WHERE id::text = ${result.id}`

      await ensureHQProduct(tx, result)
      const afterRows = await tx.$queryRaw<Record<string, unknown>[]>`SELECT * FROM products WHERE id::text = ${result.id}`;
      await createRequiredAuditLog(tx, {user_id:user.id,user_name:user.full_name,user_role:'admin',activity_type:'product_created',category:'product',description:'Created product.',metadata:{target_id:result.id,before,after:afterRows[0]},status:'completed',...getClientInfo(req)});
      return result
    })
    return NextResponse.json({ success: true, product })
  } catch (error) {
    console.error('[CREATE PRODUCT ERROR]', error)
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      return NextResponse.json({ error: 'That product barcode is already assigned to another product.' }, { status: 409 })
    }
    return NextResponse.json({ error: 'Something went wrong.' }, { status: 500 })
  }

  })
}

export async function PATCH(req: NextRequest) {
  return withAdminActivity(req, async () => {
  try {
    const user = await getCurrentUser()
    if (!user || user.role !== 'admin') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const {
      securityPin, expectedPrices, starterIdsConfirmed, id, name, description, type, image_url, barcode, is_active,
      srp, cost_price,
      regional_price, provincial_price, city_price, branch_price, reseller_price,
      pu_value, binary_eligible,
    } = await req.json()

    if (!id) {
      return NextResponse.json({ error: 'Product ID is required.' }, { status: 400 })
    }
    const officialBarcode = barcode !== undefined ? normalizedBarcode(barcode) : undefined
    if (officialBarcode === undefined && barcode !== undefined) return NextResponse.json({ error: 'Barcode must be blank or contain 4–64 letters, numbers, dots, dashes, or underscores.' }, { status: 400 })

    const fields = {price:srp,cost_price,city_price,reseller_price,branch_price}
    const keys = Object.keys(fields) as (keyof typeof fields)[]
    if(keys.some(k=>fields[k]!=null && !/^\d+(?:\.\d{1,2})?$/.test(String(fields[k]==='' ? 0 : fields[k]))))
      return NextResponse.json({error:'Check the product prices before saving.'},{status:400})
    const original = await prisma.product.findUnique({where:{id}})
    if(!original) return NextResponse.json({error:'Product not found.'},{status:404})
    const changing = keys.some(k=>fields[k]!=null && Number(fields[k])!==Number(original[k]))
    if(changing){
      if(user.is_staff || user.is_admin_delegate || (user.actor_id && user.actor_id!==user.id) || req.headers.get('origin')!==req.nextUrl.origin)
        return NextResponse.json({error:'Only the admin owner can change prices.'},{status:403})
      const verified=await verifyResellerSecurityPin(user.id,securityPin)
      if(!isSensitiveResellerPinAccepted(verified)){
        const failure=getSensitiveResellerPinFailure(verified)
        return NextResponse.json({error:failure.error},{status:failure.status})
      }
    }
    const product = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('package-upgrade-funding-configuration'))`
      const linked = await starterIds(tx)
      const group = linked.find(r=>r.id===id)
      if(group) await tx.$queryRaw`SELECT id FROM packages WHERE id=${group.package_id} FOR UPDATE`

      await tx.$queryRaw`SELECT id FROM products WHERE id::text = ${id} FOR UPDATE`;
      const beforeRows = await tx.$queryRaw<Record<string, unknown>[]>`SELECT * FROM products WHERE id::text = ${id}`;
      const before = beforeRows[0];
      if(!before || keys.some(k=>Number(original[k])!==Number(before[k]) || (changing && Number(expectedPrices?.[k])!==Number(before[k]))))
        throw new PriceConflict('Prices changed. Reopen the product to review current prices.')
      if(group && (is_active===false || binary_eligible===false || (pu_value!=null && Number(pu_value)!==1)))
        throw new PriceConflict('Remove this scent from Starter before changing its eligibility.')
      if(changing && (group || starterIdsConfirmed?.length)){
        if(!group || JSON.stringify(starterIdsConfirmed)!==JSON.stringify(linked.map(r=>r.id)))
          throw new PriceConflict('Review the current Starter scent list before updating prices.')
        const prices={price:Number(srp),reseller_price:Number(reseller_price),city_price:Number(city_price),cost_price:Number(cost_price)}
        const issue=pricingIssue(prices)
        if(issue || Number(branch_price)!==prices.cost_price) throw new PriceConflict(issue || 'Branch price must equal company cost.')
        const [open]=await tx.$queryRaw<{found:boolean}[]>`SELECT EXISTS(SELECT 1 FROM pins
          WHERE package_id=${group.package_id} AND status IN ('unused','in_transit') AND registration_points_snapshot=0) found`
        if(open.found) throw new PriceConflict('There are unused or in-transit Starter PINs. Resolve them before repricing to preserve their purchase terms.')
        await tx.product.updateMany({where:{id:{in:linked.map(r=>r.id)}},data:{...prices,branch_price:prices.cost_price}})
        await tx.package.update({where:{id:group.package_id},data:{registration_customer_price:prices.price,registration_product_value:prices.reseller_price}})
        await validateRegistrationPackage(tx,group.package_id)
      }
    const result = await tx.product.update({
      where: { id },
      data: {
        ...(name             != null && { name:             name.trim() }),
        ...(barcode          !== undefined && { barcode: officialBarcode }),
        ...(description      != null && { description:      description?.trim() || null }),
        ...(type             != null && { type }),
        ...(srp              != null && { price:            Number(srp) }),
        ...(cost_price       != null && { cost_price:       Number(cost_price) }),
        ...(regional_price   != null && { regional_price:   Number(regional_price) }),
        ...(provincial_price != null && { provincial_price: Number(provincial_price) }),
        ...(city_price       != null && { city_price:       Number(city_price) }),
        ...(branch_price     != null && { branch_price:     Number(branch_price) }),
        ...(reseller_price   != null && { reseller_price:   Number(reseller_price) }),
        ...(image_url        != null && { image_url:        image_url?.trim() || null }),
        ...(is_active        != null && { is_active }),
      },
    })

    // pu_value and binary_eligible via raw SQL (columns added outside Prisma schema)
    if (pu_value != null || binary_eligible != null) {
      const puVal  = pu_value        != null ? parseInt(pu_value)            : null
      const binVal = binary_eligible != null ? (binary_eligible !== false)   : null
      if (puVal  != null) await tx.$executeRaw`UPDATE products SET pu_value = ${puVal}::int WHERE id::text = ${id}`
      if (binVal != null) await tx.$executeRaw`UPDATE products SET binary_eligible = ${binVal}::boolean WHERE id::text = ${id}`
    }

      await ensureHQProduct(tx, result)
      const afterRows = await tx.$queryRaw<Record<string, unknown>[]>`SELECT * FROM products WHERE id::text = ${result.id}`;
      await createRequiredAuditLog(tx, {user_id:user.id,user_name:user.full_name,user_role:'admin',activity_type:'product_updated',category:'product',description:'Updated product.',metadata:{target_id:result.id,before,after:afterRows[0],starter_product_ids:changing&&group?linked.map(r=>r.id):[]},status:'completed',...getClientInfo(req)});
      return result
    })
    return NextResponse.json({ success: true, product })
  } catch (error) {
    if(error instanceof PriceConflict) return NextResponse.json({error:error.message},{status:409})
    console.error('[PATCH PRODUCT ERROR]', error)
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      return NextResponse.json({ error: 'That product barcode is already assigned to another product.' }, { status: 409 })
    }
    return NextResponse.json({ error: 'Something went wrong.' }, { status: 500 })
  }

  })
}

export async function DELETE(req: NextRequest) {
  return withAdminActivity(req, async () => {
  try {
    const user = await getCurrentUser()
    if (!user || user.role !== 'admin') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const { id } = await req.json()
    if (!id) {
      return NextResponse.json({ error: 'Product ID is required.' }, { status: 400 })
    }

    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM products WHERE id::text = ${id} FOR UPDATE`
      const before = await tx.product.findUniqueOrThrow({ where: { id } })
      const after = await tx.product.update({ where: { id }, data: { is_active: false } })
      await createRequiredAuditLog(tx, {
        user_id: user.id, user_name: user.full_name, user_role: 'admin',
        activity_type: 'product_archived', category: 'product', description: 'Archived product.',
        metadata: { target_id: id, before, after }, status: 'completed', ...getClientInfo(req),
      })
    })

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('[DELETE PRODUCT ERROR]', error)
    return NextResponse.json({ error: 'Something went wrong.' }, { status: 500 })
  }

  })
}
