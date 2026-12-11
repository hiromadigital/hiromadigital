/** Registration allocations are independent of retail SRP and repeat-order prices. */
export type RegistrationPricing = {
  registration_customer_price?: unknown
  registration_product_value?: unknown
}

export function explicitRegistrationPricing(config: RegistrationPricing) {
  const customer = config.registration_customer_price
  const products = config.registration_product_value
  if (customer == null && products == null) return null
  if (customer == null || products == null)
    throw new Error(
      'Both registration price and outlet product allocation are required.',
    )
  const cents = (value: unknown) => {
    const n = Number(value)
    if (
      !Number.isFinite(n) ||
      n <= 0 ||
      Math.abs(n * 100 - Math.round(n * 100)) > 0.00001
    )
      throw new Error(
        'Registration allocations must be positive amounts with at most two decimal places.',
      )
    return Math.round(n * 100)
  }
  const total = cents(customer),
    retained = cents(products)
  if (retained >= total)
    throw new Error(
      'Registration product allocation must be lower than the customer price.',
    )
  return {
    customerPayment: total / 100,
    resellerValue: retained / 100,
    pinAllocation: (total - retained) / 100,
  }
}

/** Largest remainder allocation in centavos; totals remain exact for mixed quantities. */
export function allocateRegistrationLines(
  total: number,
  weights: number[],
): number[] {
  const cents = Math.round(total * 100)
  const sum = weights.reduce((a, b) => a + b, 0)
  if (
    !Number.isSafeInteger(cents) ||
    cents <= 0 ||
    !Number.isFinite(sum) ||
    sum <= 0 ||
    weights.some((w) => !Number.isFinite(w) || w <= 0)
  )
    throw new Error('Invalid registration line allocation.')
  const raw = weights.map((w) => (cents * w) / sum)
  const result = raw.map(Math.floor)
  const order = raw
    .map((v, i) => ({ i, remainder: v - result[i] }))
    .sort((a, b) => b.remainder - a.remainder || a.i - b.i)
  const left = cents - result.reduce((a, b) => a + b, 0)
  for (let i = 0; i < left; i++) result[order[i].i]++
  if (result.some((v) => v <= 0))
    throw new Error(
      'Registration allocation is too small for the included product lines.',
    )
  return result.map((v) => v / 100)
}
