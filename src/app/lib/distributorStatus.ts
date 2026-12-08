/** An account is operational only when both account and outlet are active. */
export function isDistributorOperational(status: string, profileActive: boolean | undefined): boolean {
  return status === 'active' && profileActive === true
}
export function nextDistributorStatus(status: string, profileActive: boolean): 'active' | 'inactive' {
  return isDistributorOperational(status,profileActive) ? 'inactive' : 'active'
}
