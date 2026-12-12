export type RegistrationStockShortage = { product: string; required: number; available: number; missing: number }
export type RegistrationStockError = {
  code: 'REGISTRATION_STOCK_SHORTAGE'
  title: string
  error: string
  shortages: RegistrationStockShortage[]
}

export function registrationStockError(packageName: string, shortages: RegistrationStockShortage[]): RegistrationStockError {
  return {
    code: 'REGISTRATION_STOCK_SHORTAGE',
    title: 'Not enough stock to continue',
    error: `Your outlet does not have enough available stock for the ${packageName} package. Replenish and receive the missing items in Inventory, then try again with the same PIN.`,
    shortages,
  }
}
