import { getCurrentUser } from './auth'
import { memberActivation } from './memberActivation'
import prisma from './prisma'

// Only V2 registrations receive a progress row. Existing resellers have none.
export function guideEligible(profile: { id: string } | null, progress: { activated_at: Date | null } | null) {
  return !!profile && (progress === null || !!progress.activated_at)
}

export async function guideViewer() {
  const user = await getCurrentUser()
  if (!user || user.role !== 'reseller' || user.is_staff) return null
  const progress = await memberActivation(prisma, user.id)
  const profile = await prisma.resellerProfile.findUnique({
    where: { user_id: user.id }, select: { id: true },
  })
  return guideEligible(profile, progress) ? user : null
}
