import type { NextRequest } from 'next/server'
import { NextResponse } from 'next/server'
import { randomUUID } from 'node:crypto'
import { getCurrentUser } from './auth'
import { adminActorMetadata } from './adminAuditPolicy'
import { adminAuditContext } from './adminAuditContext'
import { createRequiredAuditLog, getClientInfo } from './auditLog'
import prisma from './prisma'

/** Records intent before a mutation and its HTTP outcome afterward, without body/query data.
 * Detailed transactional events remain the authoritative evidence of individual data changes.
 */
export async function withAdminActivity(req: NextRequest, action: () => Promise<Response>): Promise<Response> {
  const user = await getCurrentUser()
  if (!user || user.role !== 'admin') return action()
  if (user.is_admin_delegate && !['/api/admin/account-security','/api/admin/change-requests'].includes(req.nextUrl.pathname)) return NextResponse.json({ error: 'This admin role cannot make direct changes. An approval workflow is required.' }, { status: 403 })
  const context = {
    ...adminActorMetadata(user), ...getClientInfo(req),
    audit_request_id: randomUUID(), method: req.method, path: req.nextUrl.pathname,
  }
  return adminAuditContext.run(context, async () => {
    const record = async (event: Parameters<typeof createRequiredAuditLog>[1]) => {
      if (process.env.NODE_ENV === 'development' && context.path === '/api/admin/loyalty-wallet') {
        const { previewOrigin } = await import('./v3Stage')
        if (!previewOrigin()) {
          const { recordPracticeAudit } = await import('./localLoadRehearsal')
          return recordPracticeAudit(event)
        }
      }
      return createRequiredAuditLog(prisma, event)
    }
    const base = {
      user_id: context.actor_id, user_name: context.actor_name, user_role: 'admin',
      category: 'admin' as const, ...getClientInfo(req),
      metadata: context,
    }
    try {
      await record({ ...base, activity_type: 'admin_request_started',
        description: `Started ${context.method} ${context.path}`, status: 'under_review' })
    } catch {
      return NextResponse.json({ error: 'Activity logging is unavailable. No changes were attempted.' }, { status: 503 })
    }
    let response: Response
    try { response = await action() }
    catch (error) {
      await record({ ...base, activity_type: 'admin_request_failed',
        description: `Handler failed: ${context.method} ${context.path}`, status: 'failed', risk_level: 'high' })
      throw error
    }
    try {
      await record({ ...base,
        activity_type: response.ok ? 'admin_request_completed' : 'admin_request_failed',
        description: `${context.method} ${context.path} returned HTTP ${response.status}`,
        metadata: { ...context, http_status: response.status },
        status: response.ok ? 'completed' : 'failed', risk_level: response.ok ? 'low' : 'warning',
      })
    } catch (error) {
      // The action may already be committed. Do not report a false failure or encourage replay.
      // The durable started event remains visible for reconciliation using audit_request_id.
      console.error('[ADMIN AUDIT OUTCOME UNAVAILABLE]', context.audit_request_id, error)
    }
    return response
  })
}
