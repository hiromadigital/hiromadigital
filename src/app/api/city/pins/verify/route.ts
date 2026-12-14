import {readScentChoices} from '@/app/lib/registrationScentSelection'
import { NextRequest, NextResponse } from 'next/server'
import { getCurrentUser } from '@/app/lib/auth'
import prisma from '@/app/lib/prisma'
import { registrationStockError } from '@/app/lib/registrationStockError'
import { readRegistrationFulfillment } from '@/app/lib/registrationFulfillmentCatalog'
import {
  readIssuedRegistrationPinSnapshot,
  RegistrationPinSnapshotError,
} from '@/app/lib/registrationPinSnapshot'

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser()
    if (!user || user.role !== 'city') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    if (user.is_staff && !user.permissions?.includes('register_reseller')) return NextResponse.json({error:'Registration permission is required.'},{status:403})
    const { pin_code, pin_id } = await req.json()

    if (!(typeof pin_code==='string' && pin_code.trim()) && !(typeof pin_id==='string' && pin_id.length>0 && pin_id.length<=80)) {
      return NextResponse.json({ error: 'PIN code is required.' }, { status: 400 })
    }

    const pin = await prisma.pin.findFirst({
      where: {city_dist_id:user.id,...(typeof pin_id==='string' && pin_id.length>0 && pin_id.length<=80 ? {id:pin_id} : { pin_code: pin_code.trim().toUpperCase() })},
      select: {
        id:           true,
        pin_code:     true,
        status:       true,
        pin_type:     true,
        package_id:   true,
        city_dist_id: true,
        pin_allocation_snapshot: true,
        registration_package_name_snapshot: true,
        registration_customer_payment_snapshot: true,
        registration_reseller_value_snapshot: true,
        registration_acquisition_cost_snapshot: true,
        registration_acquisition_tier_snapshot: true,
        registration_direct_allocation_snapshot: true,
        registration_binary_allocation_snapshot: true,
        registration_points_snapshot: true,
        registration_product_line_count_snapshot: true,
        registration_units_snapshot: true,
        registration_product_snapshots: {
          select: {
            product_id: true,
            quantity: true,
            customer_line_total_snapshot: true, outlet_line_total_snapshot: true,
                srp_snapshot: true,
            reseller_price_snapshot: true,
            unit_acquisition_cost_snapshot: true,
            product: { select: { id: true, name: true } },
          },
        },
      },
    })

    if (!pin) {
      return NextResponse.json({ error: 'PIN not found. Please check and try again.' }, { status: 404 })
    }

    if (pin.status !== 'unused') {
      return NextResponse.json({ error: `This PIN has already been ${pin.status}.` }, { status: 400 })
    }

    if (pin.pin_type !== 'registration') {
      return NextResponse.json({ error: 'This is an Upgrade PIN. Use it only from the reseller’s Upgrade Package action.' }, { status: 400 })
    }

    if (pin.city_dist_id !== user.id) {
      return NextResponse.json({ error: 'This PIN does not belong to your account.' }, { status: 400 })
    }

    const issued = readIssuedRegistrationPinSnapshot(pin)
    const scentCatalog = await readScentChoices(prisma,pin.id,user.id,issued)
    const fulfillment = scentCatalog.enabled ? {snapshot:issued,products:null} : await readRegistrationFulfillment(prisma, pin.id, issued)
    const snapshot = fulfillment.snapshot
    const names = new Map([
      ...pin.registration_product_snapshots.map(p => [p.product_id, p.product] as const),
      ...(fulfillment.products || []).map(p => [p.product_id, p.product] as const),
    ])

    // Inventory and displayed economics must use the same frozen product rows
    // that will be consumed by registration.
    const packageProductIds = snapshot.products.map((product) => product.product_id)

    const inventoryItems = await prisma.inventory.findMany({
      where:  { owner_id: user.id, product_id: { in: packageProductIds } },
      select: { product_id: true, quantity: true, reserved_quantity: true },
    })

    const inventoryMap = new Map(inventoryItems.map((i) => [i.product_id, i.quantity - i.reserved_quantity]))

    const productName = new Map([...names].map(([id, product]) => [id, product.name]))
    const stockErrors = snapshot.products
      .filter((product) => (inventoryMap.get(product.product_id) ?? 0) < product.quantity)
      .map((product) => {
        const available = Math.max(0, inventoryMap.get(product.product_id) ?? 0)
        return { product: productName.get(product.product_id) || 'Product', required: product.quantity, available, missing: product.quantity - available }
      })

    if (!scentCatalog.enabled && stockErrors.length > 0) {
      return NextResponse.json(registrationStockError(snapshot.packageName, stockErrors), { status: 400 })
    }

    return NextResponse.json({
      pin: {
        id: pin.id,
        pin_code: pin.pin_code,
        status: pin.status,
        scent_selection_required: scentCatalog.enabled,
        scent_choices: scentCatalog.choices.map(c=>({id:c.product.id,name:c.product.name,available:c.available})),
        pin_type: pin.pin_type,
        package: {
          id: snapshot.packageId,
          name: snapshot.packageName,
          price: snapshot.pinAllocation,
          customer_payment: snapshot.customerPayment,
          outlet_product_value: snapshot.resellerValue,
          acquisition_cost: snapshot.acquisitionCost,
          registration_profit: snapshot.resellerValue - snapshot.acquisitionCost,
          products: snapshot.products.map((item) => ({
            quantity: item.quantity,
            product: {
              id: item.product_id,
              name: names.get(item.product_id)?.name || 'Product',
              price: Number(item.srp_snapshot),
              reseller_price: Number(item.reseller_price_snapshot),
            },
          })),
        },
      },
    })
  } catch (error) {
    console.error('[VERIFY PIN ERROR]', error)
    return NextResponse.json(
      { error: error instanceof RegistrationPinSnapshotError ? error.message : 'Something went wrong.' },
      { status: error instanceof RegistrationPinSnapshotError ? 409 : 500 },
    )
  }
}
