import type { Prisma } from '@prisma/client'
import { explicitRegistrationPricing } from './registrationPricing'
import { buildRegistrationPinSnapshot } from './registrationPinSnapshot'
import { PackageFundingConfigurationError } from './packageUpgradeConfiguration'

export function registrationPackageConfig(
  customer: unknown,
  productValue: unknown,
  pin: unknown,
) {
  try {
    const config = {
      registration_customer_price: customer ?? null,
      registration_product_value: productValue ?? null,
    }
    const pricing = explicitRegistrationPricing(config)
    if (pricing && Math.abs(Number(pin) - pricing.pinAllocation) >= 0.005)
      throw new Error(
        'PIN price must equal registration price minus outlet product allocation.',
      )
    return {
      registration_customer_price: pricing?.customerPayment ?? null,
      registration_product_value: pricing?.resellerValue ?? null,
    }
  } catch (error) {
    throw new PackageFundingConfigurationError(
      error instanceof Error ? error.message : 'Invalid registration pricing.',
    )
  }
}

export async function validateRegistrationPackage(
  tx: Prisma.TransactionClient,
  id: string,
) {
  const pkg = await tx.package.findUniqueOrThrow({
    where: { id },
    include: { products: { include: { product: true } } },
  })
  if (pkg.registration_customer_price == null) return
  try {
    // Both outlet tiers must remain funded. These are registration allocations;
    // regular reseller prices on products are never modified.
    for (const tier of ['city', 'branch'] as const)
      buildRegistrationPinSnapshot({
        packageId: pkg.id,
        packageName: pkg.name,
        configuredPinPrice: pkg.price,
        ...registrationPackageConfig(
          pkg.registration_customer_price,
          pkg.registration_product_value,
          pkg.price,
        ),
        directAllocation: pkg.direct_referral_bonus,
        points: pkg.pairing_bonus_value,
        acquisitionTier: tier,
        products: pkg.products,
      })
  } catch (error) {
    throw new PackageFundingConfigurationError(
      error instanceof Error ? error.message : 'Invalid registration package.',
    )
  }
}
