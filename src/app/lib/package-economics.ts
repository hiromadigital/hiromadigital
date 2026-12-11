import {
  explicitRegistrationPricing,
  type RegistrationPricing,
} from './registrationPricing'
export interface PackageEconomicProduct {
  quantity: number
  product: {
    price: unknown
    reseller_price: unknown
  }
}

export function calculatePackageEconomics(
  products: PackageEconomicProduct[],
  config: RegistrationPricing = {},
  tier: 'city' | 'branch' | 'admin' = 'city',
) {
  const explicit = explicitRegistrationPricing(config)
  if (explicit && tier === 'city') return explicit
  const standard = products.reduce(
    (totals, item) => {
      const srp = Number(item.product.price || 0)
      const resellerPrice = Number(item.product.reseller_price) || srp
      totals.customerPayment += srp * item.quantity
      totals.resellerValue += resellerPrice * item.quantity
      totals.pinAllocation += Math.max(0, srp - resellerPrice) * item.quantity
      return totals
    },
    { customerPayment: 0, resellerValue: 0, pinAllocation: 0 },
  )
  if (!explicit) return standard
  return explicitRegistrationPricing({
    registration_customer_price: explicit.customerPayment,
    registration_product_value: standard.resellerValue,
  })!
}
