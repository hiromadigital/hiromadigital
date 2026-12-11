import { allocateRegistrationLines } from './registrationPricing'
import { parseRegistrationPinSnapshot, RegistrationPinSnapshotError, type RegistrationPinSnapshot, type RegistrationSnapshotProductInput } from './registrationPinSnapshot'

/** Preserve the paid contract; substitute only an economically equivalent bundle. */
export function resolveRegistrationFulfillment(issued: RegistrationPinSnapshot, current: RegistrationSnapshotProductInput[]) {
  const key = (rows: { product_id: string; quantity: number }[]) => rows.map(p => `${p.product_id}:${p.quantity}`).sort().join('|')
  if (key(issued.products) === key(current)) return issued
  const cents = (n: number) => Math.round(n * 100)
  const sum = (rows: RegistrationPinSnapshot['products'], field: 'srp_snapshot' | 'reseller_price_snapshot' | 'unit_acquisition_cost_snapshot') => rows.reduce((n, p) => n + cents(p[field]) * p.quantity, 0)
  const products = current.map(p => ({
    product_id: p.product_id, quantity: p.quantity,
    srp_snapshot: Number(p.product.price),
    reseller_price_snapshot: Number(p.product.reseller_price) || Number(p.product.price),
    unit_acquisition_cost_snapshot: issued.acquisitionTier === 'city'
      ? Number(p.product.city_price) || Number(p.product.cost_price)
      : issued.acquisitionTier === 'branch' ? Number(p.product.branch_price) || Number(p.product.cost_price) : Number(p.product.cost_price),
  }))
  if (!products.length || new Set(products.map(p => p.product_id)).size !== products.length
    || products.some(p => !Number.isSafeInteger(p.quantity) || p.quantity < 1)
    || products.reduce((n, p) => n + p.quantity, 0) !== issued.units
    || (['srp_snapshot', 'reseller_price_snapshot', 'unit_acquisition_cost_snapshot'] as const).some(field => sum(products, field) !== sum(issued.products, field))) {
    throw new RegistrationPinSnapshotError('The updated package changes quantity, cost or product value. Admin pricing review is required before this unused PIN can use the new contents.')
  }
  const customer = allocateRegistrationLines(issued.customerPayment, products.map(p => p.srp_snapshot * p.quantity))
  const outlet = allocateRegistrationLines(issued.resellerValue, products.map(p => p.reseller_price_snapshot * p.quantity))
  return parseRegistrationPinSnapshot({ ...issued, productLineCount: products.length,
    products: products.map((p, i) => ({ ...p, customer_line_total_snapshot: customer[i], outlet_line_total_snapshot: outlet[i] })),
  })
}
