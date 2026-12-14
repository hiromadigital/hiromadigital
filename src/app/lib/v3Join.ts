import type {Prisma} from '@prisma/client'
import prisma from './prisma'
import {memberActivation} from './memberActivation'

import {joinOrigin} from './v3Stage'
export {joinOrigin}

export async function findSponsor(username:string, db:Pick<Prisma.TransactionClient,'$queryRaw'>=prisma) {
  if (!joinOrigin() || !/^[a-z0-9_.-]{2,60}$/.test(username)) return null
  const [sponsor]=await db.$queryRaw<{id:string;username:string}[]>`
    SELECT u.id,u.username FROM users u WHERE u.username=${username} AND u.role='reseller'
    AND u.status='active' AND NOT u.login_disabled AND (
      EXISTS (SELECT FROM v3_memberships r WHERE r.user_id=u.id)
      OR EXISTS (SELECT FROM reseller_profiles p WHERE p.user_id=u.id)
    )`
  if (sponsor && !sponsor.id.startsWith('v3_')) {
    const progress=await memberActivation(db,sponsor.id)
    if (progress && !progress.activated_at) return null
  }
  return sponsor ?? null
}
