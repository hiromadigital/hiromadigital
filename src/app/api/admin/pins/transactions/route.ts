import { withAdminActivity } from '@/app/lib/adminActivity'
import { NextRequest, NextResponse } from 'next/server'
import { getCurrentUser } from '@/app/lib/auth'
import { createRequiredAuditLog, getClientInfo } from '@/app/lib/auditLog'
import prisma from '@/app/lib/prisma'

const headers = {'Cache-Control':'private, no-store'}
const fail = (error:string,status=400)=>NextResponse.json({error},{status,headers})

export async function GET(req:NextRequest) {
  const user = await getCurrentUser()
  if (user?.role !== 'admin') return fail('Unauthorized',403)
  const q = req.nextUrl.searchParams
  const page = Number(q.get('page') || 1)
  const from = new Date(q.get('from')+'T00:00:00+08:00')
  const to = new Date(q.get('to')+'T00:00:00+08:00')
  if (!Number.isSafeInteger(page) || page<1 || page>10000000 || !(from<=to)) return fail('Check the date range and page.')
  to.setUTCDate(to.getUTCDate()+1)
  const term = (q.get('search')||'').trim().toLowerCase().slice(0,120)
  // Group before pagination. Unlinked historical PINs have no trustworthy batch ID.
  const [result] = await prisma.$queryRaw<{batches:unknown[],summary:unknown,total:number}[]>`
    WITH issued AS (
      SELECT p.id, p.created_at, p.status::text AS state,
        COALESCE('transfer:'||t.id, 'request:'||r.id, 'order:'||o.id, 'legacy:'||p.id) AS source,
        COALESCE(t.reference_number, 'REQ-'||r.id, o.order_number, 'Legacy '||left(p.id,8)) AS reference,
        CASE WHEN t.id IS NOT NULL THEN 'Branch transfer' WHEN r.id IS NOT NULL THEN 'PIN request'
          WHEN o.id IS NOT NULL THEN 'City sale' ELSE 'Legacy PIN' END AS kind,
        COALESCE(t.sale_value,r.total_amount,o.total_amount) AS amount,
        COALESCE(t.status,r.payment_status,o.payment_status::text,'unverified') AS payment,
        COALESCE(r.payment_reference,o.payment_reference) AS receipt,
        u.full_name AS recipient,u.username, p.city_dist_id,
        COALESCE(a.full_name,'Unknown') AS actor,a.username AS actor_username,
        b.full_name AS receiver,t.received_at,
        COALESCE(p.registration_package_name_snapshot,k.name) AS package
      FROM pins p JOIN users u ON u.id=p.city_dist_id JOIN packages k ON k.id=p.package_id
      LEFT JOIN pin_transfers t ON t.id=p.funding_pin_transfer_id
      LEFT JOIN pin_requests r ON r.id=p.funding_pin_request_id
      LEFT JOIN orders o ON o.id=p.funding_order_id
      LEFT JOIN users a ON a.id=COALESCE(p.generated_by_actor_id::text,t.initiated_by_actor_id::text,r.approved_by_actor_id::text,p.generated_by)
      LEFT JOIN users b ON b.id=t.received_by_actor_id::text
      WHERE p.created_at >= (${from}::timestamptz AT TIME ZONE 'UTC')
        AND p.created_at < (${to}::timestamptz AT TIME ZONE 'UTC')
    ), batches AS (
      SELECT source,reference,kind,amount,payment,receipt,recipient,username,actor,actor_username,receiver,received_at,package,
        min(created_at) AT TIME ZONE 'UTC' AS issued_at,array_agg(id ORDER BY id) AS ids,
        count(*) AS total,count(*) FILTER(WHERE state='in_transit') AS in_transit,
        count(*) FILTER(WHERE state='unused') AS unused,count(*) FILTER(WHERE state='used') AS used,
        count(*) FILTER(WHERE state='expired') AS expired,count(*) FILTER(WHERE state='cancelled') AS cancelled
      FROM issued
      WHERE strpos(lower(concat_ws(' ',reference,recipient,username,actor,actor_username,receipt,package,kind,payment)),${term})>0
      GROUP BY source,reference,kind,amount,payment,receipt,city_dist_id,recipient,username,actor,actor_username,receiver,received_at,package
    )
    SELECT count(*)::int AS total,
      json_build_object('total',coalesce(sum(total),0),'unused',coalesce(sum(unused),0),
        'used',coalesce(sum(used),0),'in_transit',coalesce(sum(in_transit),0),
        'expired',coalesce(sum(expired),0),'cancelled',coalesce(sum(cancelled),0)) AS summary,
      coalesce((SELECT json_agg(x) FROM (SELECT * FROM batches ORDER BY issued_at DESC,source DESC LIMIT 15 OFFSET ${(page-1)*15}) x),'[]') AS batches
    FROM batches`
  return NextResponse.json({...result,meta:{page,pageSize:15,total:result.total,totalPages:Math.max(1,Math.ceil(result.total/15))}},{headers})
}

export async function POST(req:NextRequest) {
  return withAdminActivity(req, async () => {
    const user = await getCurrentUser()
    if (user?.role !== 'admin' || user.is_admin_delegate) return fail('Admin access required.',403)
    if (req.headers.get('origin')!==req.nextUrl.origin) return fail('Invalid origin.',403)
    const body = await req.json().catch(()=>null)
    const ids = body?.ids
    if (!['view','export'].includes(body?.action) || !Array.isArray(ids) || !ids.length || ids.length>100 ||
      ids.some(id=>typeof id!=='string'||id.length>80) || new Set(ids).size!==ids.length) return fail('Invalid PIN selection.')
    const pins = await prisma.pin.findMany({where:{id:{in:ids}},orderBy:{id:'asc'},
      select:{id:true,pin_code:true,status:true,used_at:true,used_by_user:{select:{full_name:true}}}})
    if (pins.length!==ids.length) return fail('Refresh PIN Manager and try again.',409)
    await createRequiredAuditLog(prisma,{user_id:user.actor_id||user.id,user_name:user.actor_name||user.full_name,
      user_role:'admin',category:'pin',activity_type:body.action==='export'?'pin_codes_exported':'pin_codes_viewed',
      description:'Requested '+pins.length+' PIN codes for '+body.action+'.',metadata:{pin_ids:ids},status:'completed',...getClientInfo(req)})
    return NextResponse.json({pins},{headers})
  })
}
