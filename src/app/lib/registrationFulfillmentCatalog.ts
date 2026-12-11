import type { Prisma } from '@prisma/client'
import { resolveRegistrationFulfillment } from './registrationFulfillment'
import type { RegistrationPinSnapshot } from './registrationPinSnapshot'

export async function readRegistrationFulfillment(db: Pick<Prisma.TransactionClient, 'package' | 'posRegistrationIntake'>, pinId: string, issued: RegistrationPinSnapshot) {
  // A POS payment/release is already a customer commitment, even before encoding.
  const intake = await db.posRegistrationIntake.findFirst({ where: { pin_id: pinId }, select: { id: true } })
  if (intake) return { snapshot: issued, products: null }
  const pkg = await db.package.findUniqueOrThrow({ where: { id: issued.packageId }, select: {
    products: { select: { product_id: true, quantity: true, product: { select: {
      id: true, name: true, type: true, price: true, reseller_price: true, city_price: true, branch_price: true, cost_price: true,
    } } } },
  } })
  return { snapshot: resolveRegistrationFulfillment(issued, pkg.products), products: pkg.products }
}
