import { NextRequest, NextResponse } from 'next/server'
import { deleteAuthCookie, deleteTwoFactorChallengeCookie, getCurrentUser } from '@/app/lib/auth'

import { createRequiredAuditLog, getClientInfo } from '@/app/lib/auditLog'
import { adminActorMetadata } from '@/app/lib/adminAuditPolicy'
import prisma from '@/app/lib/prisma'

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser()
    if (user?.role === 'admin') {
      // Logout remains available even if the audit store is down.
      try {
        const actor = adminActorMetadata(user)
        await createRequiredAuditLog(prisma, {
          user_id: actor.actor_id, user_name: actor.actor_name, user_role: 'admin',
          activity_type: 'logout', category: 'auth', description: 'Admin signed out.',
          metadata: actor, status: 'completed', ...getClientInfo(req),
        })
      } catch (error) { console.error('[ADMIN LOGOUT AUDIT ERROR]', error) }
    }
    // ── Delete the auth cookie ──
    await Promise.all([deleteAuthCookie(), deleteTwoFactorChallengeCookie()])

    return NextResponse.json({
      success: true,
      message: 'Logged out successfully.',
    })
  } catch (error) {
    console.error('[LOGOUT ERROR]', error)
    return NextResponse.json(
      { error: 'Something went wrong. Please try again.' },
      { status: 500 }
    )
  }
}
