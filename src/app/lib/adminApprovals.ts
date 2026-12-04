import { randomUUID } from 'node:crypto'
import type { Prisma } from '@prisma/client'
import prisma from './prisma'
import type { JWTPayload } from './auth'
import { createRequiredAuditLog } from './auditLog'
import { adminActorMetadata } from './adminAuditPolicy'
import { APPROVAL_ACTIONS, ApprovalError, approvalActor, canSubmitApproval, canReviewApproval, normalizeProduct, normalizeSettings, productSnapshot, sameApprovalValues, SETTING_KEYS, type ApprovalAction, type ChangeValues } from './adminApprovalPolicy'

type Tx = Prisma.TransactionClient
export type AdminChangeRequest = {
  id: string; owner_id: string; maker_id: string; maker_name: string; client_request_id: string;
  action: ApprovalAction; target_id: string | null; reason: string; before_values: ChangeValues; proposed_values: ChangeValues;
  status: string; reviewer_id: string | null; reviewer_name: string | null; decision_reason: string | null; applied_target_id: string | null; created_at: Date; decided_at: Date | null
}
function text(value: unknown, label: string, min: number, max: number) {
  if (typeof value !== 'string' || value.trim().length < min || value.trim().length > max) throw new ApprovalError(`${label} must contain ${min}–${max} characters.`)
  return value.trim()
}
// Recheck and lock identities inside the transaction, not just the session cookie.
async function freshPrincipal(tx: Tx, user: JWTPayload) {
  if (user.role !== 'admin' || user.is_staff || !approvalActor(user)) throw new ApprovalError('Admin governance access is required.',403)
  const actor = approvalActor(user)!
  const owners = await tx.$queryRaw<{id:string;admin_access_managed:boolean;role:string;status:string;login_disabled:boolean}[]>`SELECT id,admin_access_managed,role,status,login_disabled FROM users WHERE id=${user.id} FOR SHARE`
  const owner = owners[0]
  if (!owner || owner.admin_access_managed || owner.role !== 'admin' || owner.status !== 'active' || owner.login_disabled) throw new ApprovalError('The owner account is unavailable.',403)
  if (!user.is_admin_delegate) return user
  const rows = await tx.$queryRaw<{access_role:string;is_active:boolean;role:string;status:string;login_disabled:boolean;admin_access_managed:boolean}[]>`
    SELECT a.access_role,a.is_active,u.role,u.status,u.login_disabled,u.admin_access_managed FROM admin_access_accounts a JOIN users u ON u.id=a.user_id
    WHERE a.user_id=${actor} AND a.owner_id=${user.id} FOR SHARE OF a,u`
  const account = rows[0]
  if (!account?.is_active || account.role !== 'admin' || !account.admin_access_managed || account.status !== 'active' || account.login_disabled) throw new ApprovalError('This admin account is no longer active.',403)
  return { ...user, admin_access_role: account.access_role } as JWTPayload
}
async function snapshot(tx: Tx, action: ApprovalAction, target: string | null) {
  if (action === 'product_create') return {} as ChangeValues
  if (action === 'settings_update') {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('admin-system-settings'))`
    const rows = await tx.systemSetting.findMany({where:{key:{in:[...SETTING_KEYS]}}})
    return Object.fromEntries(SETTING_KEYS.map(key => [key,rows.find(r=>r.key===key)?.value ?? null])) as ChangeValues
  }
  const rows = await tx.$queryRaw<Record<string,unknown>[]>`SELECT * FROM products WHERE id=${target} FOR UPDATE`
  if (!rows[0]) throw new ApprovalError('Product no longer exists.',404)
  return productSnapshot(rows[0])
}
async function evidence(tx: Tx, user: JWTPayload, request: AdminChangeRequest, event: string, extra: Record<string,unknown> = {}) {
  await createRequiredAuditLog(tx,{
    user_id: approvalActor(user), user_name: user.actor_name || user.full_name,user_role:'admin', category:'admin',
    activity_type: event, description: `${event.replaceAll('_',' ')}: ${request.action}`,
    metadata:{...adminActorMetadata(user),request_id:request.id,maker_id:request.maker_id,reviewer_id:request.reviewer_id,target_id:request.applied_target_id||request.target_id,action:request.action,before:request.before_values,after:request.proposed_values,reason:request.reason,...extra},status:'completed',risk_level:'high',
  })
}
export async function listAdminChanges(user: JWTPayload, page = 1, status = 'all') {
  return prisma.$transaction(async tx => {
    const current = await freshPrincipal(tx,user)
    const offset = (page-1)*20
    const rows = await tx.$queryRaw<AdminChangeRequest[]>`SELECT * FROM admin_change_requests WHERE owner_id=${user.id} AND (${status}='all' OR status=${status}) ORDER BY created_at DESC,id DESC LIMIT 21 OFFSET ${offset}`
    return {requests:rows.slice(0,20),hasMore:rows.length>20,actor_id:approvalActor(current),role:current.is_admin_delegate?current.admin_access_role:'owner'}
  })
}
export async function approvalSettings(user: JWTPayload) {
  return prisma.$transaction(async tx => { await freshPrincipal(tx,user); return snapshot(tx,'settings_update',null) })
}
export async function submitAdminChange(user: JWTPayload, body: Record<string,unknown>) {
  const action = body.action as ApprovalAction
  if (!APPROVAL_ACTIONS.includes(action)) throw new ApprovalError('Unsupported change type.')
  const reason = text(body.reason,'Reason',10,2000)
  const clientId = text(body.client_request_id,'Submission ID',16,100)
  const target = ['product_update','product_archive'].includes(action) ? text(body.target_id,'Product ID',1,200) : null
  return prisma.$transaction(async tx => {
    const current = await freshPrincipal(tx,user)
    if (!canSubmitApproval(current)) throw new ApprovalError('Only a Maker or Owner can submit a change.',403)
    const actor = approvalActor(current)!
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`admin-request:${actor}:${clientId}`}))`
    const existing = await tx.$queryRaw<AdminChangeRequest[]>`SELECT * FROM admin_change_requests WHERE owner_id=${user.id} AND maker_id=${actor} AND client_request_id=${clientId}`
    if (existing[0]) return existing[0] // Retry returns the original immutable submission.
    const before = await snapshot(tx,action,target)
    let values: ChangeValues
    if (action === 'settings_update') values = normalizeSettings(body.values,before)
    else if (action === 'product_archive') values = {is_active:false}
    else values = normalizeProduct(body.values, action==='product_create')
    const proposed = action==='product_create' ? values : {...before,...values}
    if (sameApprovalValues(before,proposed)) throw new ApprovalError('No values have changed.')
    const id = randomUUID()
    const rows = await tx.$queryRaw<AdminChangeRequest[]>`INSERT INTO admin_change_requests(id,owner_id,maker_id,maker_name,client_request_id,action,target_id,reason,before_values,proposed_values)
      VALUES(${id},${user.id},${actor},${current.actor_name||current.full_name},${clientId},${action},${target},${reason},${JSON.stringify(before)}::jsonb,${JSON.stringify(proposed)}::jsonb) RETURNING *`
    await evidence(tx,current,rows[0],'admin_change_submitted')
    return rows[0]
  })
}
async function applyChange(tx: Tx, request: AdminChangeRequest, reviewer: JWTPayload) {
  const after = request.proposed_values
  if (request.action === 'settings_update') {
    const updates = Object.fromEntries(Object.entries(after).filter(([key,value])=>!sameApprovalValues(value,request.before_values[key])))
    normalizeSettings(updates,request.before_values)
    for (const [key,value] of Object.entries(updates)) await tx.systemSetting.upsert({where:{key},create:{key,value:String(value),updated_by:approvalActor(reviewer)},update:{value:String(value),updated_by:approvalActor(reviewer),updated_at:new Date()}})
  } else {
    const values = normalizeProduct(after,true)
    // Explicit allowlist: stored requests can never execute arbitrary endpoints or SQL.
    const data = {
      name:String(values.name),barcode:values.barcode as string|null,description:values.description as string|null,type:values.type as 'physical'|'digital',image_url:values.image_url as string|null,
      price:String(values.price),cost_price:String(values.cost_price),regional_price:String(values.regional_price),provincial_price:String(values.provincial_price),city_price:String(values.city_price),branch_price:String(values.branch_price),reseller_price:String(values.reseller_price),
      pu_value:Number(values.pu_value),binary_eligible:Boolean(values.binary_eligible),is_active:Boolean(values.is_active),
    }
    if (request.action === 'product_create') return (await tx.product.create({data})).id
    else return (await tx.product.update({where:{id:request.target_id!},data})).id
  }
}
export async function decideAdminChange(user: JWTPayload, body: Record<string,unknown>) {
  const id = text(body.id,'Request ID',1,200)
  const decision = body.decision
  if (!['approve','reject','cancel'].includes(String(decision))) throw new ApprovalError('Invalid decision.')
  const reason = decision==='reject' ? text(body.reason,'Rejection reason',10,2000) : text(body.reason || 'Reviewed and approved.', 'Decision reason',1,2000)
  return prisma.$transaction(async tx => {
    const current = await freshPrincipal(tx,user)
    const rows = await tx.$queryRaw<AdminChangeRequest[]>`SELECT * FROM admin_change_requests WHERE id=${id} AND owner_id=${user.id} FOR UPDATE`
    const request = rows[0]
    if (!request) throw new ApprovalError('Request not found.',404)
    if (request.status !== 'pending') throw new ApprovalError('This request has already been decided. Refresh the list.',409)
    const actor = approvalActor(current)!
    let status: string
    let appliedTarget: string | null = null
    if (decision==='cancel') {
      if (actor!==request.maker_id || !canSubmitApproval(current)) throw new ApprovalError('Only the original Maker can cancel this request.',403)
      status='cancelled'
    } else {
      if (!canReviewApproval(current,request.maker_id)) throw new ApprovalError('An independent Approver or Owner must review this request. Self-approval is blocked.',403)
      if (decision==='reject') status='rejected'
      else {
        // Creator must still belong to this owner and retain Maker authority.
        await tx.$queryRaw`SELECT user_id FROM admin_access_accounts WHERE user_id=${request.maker_id} FOR SHARE`
        const makers = await tx.$queryRaw<{id:string}[]>`SELECT u.id FROM users u LEFT JOIN admin_access_accounts a ON a.user_id=u.id
          WHERE u.id=${request.maker_id} AND u.role='admin' AND u.status='active' AND NOT u.login_disabled
          AND ((u.id=${user.id} AND NOT u.admin_access_managed) OR (u.admin_access_managed AND a.owner_id=${user.id} AND a.is_active AND a.access_role='maker')) FOR SHARE OF u`
        if (!makers.length) throw new ApprovalError('The submitting Maker no longer has access. Reject this request.',409)
        const before = await snapshot(tx,request.action,request.target_id)
        status = sameApprovalValues(before,request.before_values) ? 'approved' : 'stale'
        if (status==='approved') appliedTarget = await applyChange(tx,request,current) ?? null
      }
    }
    const finalReason = status==='stale' ? 'The original data changed after submission. Submit a new request.' : reason
    const result = await tx.$queryRaw<AdminChangeRequest[]>`UPDATE admin_change_requests SET status=${status},reviewer_id=${decision==='cancel'?null:actor},reviewer_name=${decision==='cancel'?null:current.actor_name||current.full_name},decision_reason=${finalReason},applied_target_id=${appliedTarget},decided_at=clock_timestamp() WHERE id=${id} RETURNING *`
    await evidence(tx,current,result[0],`admin_change_${status}`,{decision_reason:finalReason})
    return result[0]
  })
}
