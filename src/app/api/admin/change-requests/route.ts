import { NextRequest, NextResponse } from 'next/server'
import { getCurrentUser } from '@/app/lib/auth'
import { ApprovalError } from '@/app/lib/adminApprovalPolicy'
import { approvalSettings, listAdminChanges, submitAdminChange, decideAdminChange } from '@/app/lib/adminApprovals'
import { withAdminActivity } from '@/app/lib/adminActivity'

export const dynamic = 'force-dynamic'
async function handle(req: NextRequest, method: 'GET'|'POST'|'PATCH') {
  try {
    const user = await getCurrentUser()
    if (!user || user.role!=='admin' || user.is_staff) return NextResponse.json({error:'Admin governance access is required.'},{status:403})
    if (method==='GET') {
      if (req.nextUrl.searchParams.get('resource')==='settings') return NextResponse.json({settings:await approvalSettings(user)})
      const status = req.nextUrl.searchParams.get('status') || 'all'
      if (!['all','pending','approved','rejected','cancelled','stale'].includes(status)) throw new ApprovalError('Invalid status.')
      const page = Number(req.nextUrl.searchParams.get('page') || 1)
      if (!Number.isInteger(page) || page<1 || page>10000) throw new ApprovalError('Invalid page.')
      return NextResponse.json(await listAdminChanges(user,page,status))
    }
    if (Number(req.headers.get('content-length')||0)>30000) throw new ApprovalError('Request is too large.',413)
    const body = await req.json()
    if (!body || typeof body!=='object' || Array.isArray(body) || JSON.stringify(body).length>30000) throw new ApprovalError('Invalid request body.')
    const request = method==='POST' ? await submitAdminChange(user,body) : await decideAdminChange(user,body)
    return NextResponse.json({request},{status:method==='POST'?201:200})
  } catch (error) {
    if (error instanceof ApprovalError) return NextResponse.json({error:error.message},{status:error.status})
    if (error instanceof SyntaxError) return NextResponse.json({error:'Invalid JSON.'},{status:400})
    if (error && typeof error==='object' && 'code' in error && error.code==='P2002') return NextResponse.json({error:'The barcode or submission already exists. Refresh and review.'},{status:409})
    console.error('[ADMIN CHANGE REQUEST ERROR]',error)
    return NextResponse.json({error:'The approval service is unavailable. No partial changes were saved. Please contact the owner.'},{status:503})
  }
}
export const GET = (req: NextRequest) => handle(req,'GET')
export async function POST(req: NextRequest) { return withAdminActivity(req,()=>handle(req,'POST')) }
export async function PATCH(req: NextRequest) { return withAdminActivity(req,()=>handle(req,'PATCH')) }
