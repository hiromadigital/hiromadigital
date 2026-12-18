import {purchaseHistory,type PurchaseReport} from '@/app/lib/outletPurchaseHistory'
import {referralReport,sponsorRewards} from '@/app/lib/directReferralReport'
import {getCurrentUser} from '@/app/lib/auth'
import prisma from '@/app/lib/prisma'
import {memberOrigin,previewOrigin} from '@/app/lib/v3Stage'

export async function GET(req:Request){
  const view=new URL(req.url).searchParams.get('view')
  if(view==='progress'||view==='credits'||view==='directs'||view==='legacy'||view==='reseller'||view==='dashboard'){
    if(!memberOrigin())return new Response(null,{status:403})
    const sponsor=await getCurrentUser()
    if(!sponsor||sponsor.role!=='reseller'||sponsor.is_staff||sponsor.actor_id||sponsor.is_admin_delegate)
      return new Response(null,{status:403})
      if(view==='progress'){
        // Return at most six groups, scoped to direct referrals of this member.
        const groups=await prisma.$queryRaw<{stage:number;members:number}[]>`
          SELECT least(m.verified_bottles,5) AS stage,count(*)::int AS members
          FROM public.v3_referrals r JOIN public.v3_memberships m USING(user_id)
          WHERE r.sponsor_id=${sponsor.id}
          GROUP BY 1`
        return Response.json(groups,{headers:{'Cache-Control':'private, no-store'}})
      }
    if(view==='directs'||view==='credits'){
      const params=new URL(req.url).searchParams
      const page=Number(params.get('page')??1)
      const buyer=params.get('buyer')??''
      const search=(params.get('q')??'').trim().replace(/^@/,'')
      if(!Number.isSafeInteger(page)||page<1||page>100000||buyer.length>60||search.length>100)
        return new Response(null,{status:400})
      const [row]=await prisma.$queryRaw<{report:object}[]>(referralReport(sponsor.id,page,search,buyer,view==='credits'))
      return Response.json(row.report,{headers:{'Cache-Control':'private, no-store'}})
    }
    if(view==='reseller'||view==='dashboard'){
      if(!sponsor.id.startsWith('v3_'))return new Response(null,{status:403})
      const [row]=await prisma.$queryRaw<object[]>`
        SELECT totals.*,b.pending::text,b.available::text FROM (${sponsorRewards(sponsor.id)}) totals
        CROSS JOIN v3_member_balances b JOIN v3_memberships m ON m.user_id=b.user_id
        WHERE b.user_id=${sponsor.id} AND ((m.approved_tier='reseller' AND m.approved_at<=now()) OR (m.approved_tier IS NULL AND ${view==='dashboard'}))`
      if(!row)return new Response(null,{status:403})
      return Response.json(row,{headers:{'Cache-Control':'private, no-store'}})
    }
    if(sponsor.id.startsWith('v3_'))return new Response(null,{status:403})
    const [summary]=await prisma.$queryRaw<object[]>(sponsorRewards(sponsor.id))
    return Response.json(summary,{headers:{'Cache-Control':'private, no-store'}})
  }
  const verified=view==='verified'||view==='receipts'||view==='purchases'
  const origin=verified?memberOrigin():previewOrigin()
  const user=origin && await getCurrentUser()
  if(!user || !user.id.startsWith('v3_') || user.role!=='reseller' || user.is_staff)
    return new Response(null,{status:403})
  if(verified){
    try{
      if(view==='purchases'){
        if(user.actor_id||user.is_admin_delegate)return new Response(null,{status:403})
        const page=Number(new URL(req.url).searchParams.get('page')??1)
        if(!Number.isSafeInteger(page)||page<1||page>100000)return new Response(null,{status:400})
        const [row]=await prisma.$queryRaw<{report:PurchaseReport}[]>(purchaseHistory(user.id,page))
        return Response.json(row.report,{headers:{'Cache-Control':'private, no-store'}})
      }
      if(view==='receipts'){
        const rows=await prisma.$queryRaw`SELECT p.name,s.units,s.price,s.submitted_at,s.approved
          FROM v3_sales_history s JOIN products p ON p.id=s.product_id WHERE s.buyer_id=${user.id}
          ORDER BY s.submitted_at DESC LIMIT 50`
        return Response.json(rows,{headers:{'Cache-Control':'private, no-store'}})
      }
      const [balance]=await prisma.$queryRaw<object[]>`
        SELECT EXISTS(SELECT FROM v3_memberships m WHERE m.user_id=b.user_id AND m.approved_tier IS NULL) loyalty,b.earned::text,b.pending::text,b.available::text,b.verified_bottles,
          coalesce((SELECT json_agg(c) FROM (
            SELECT bucket,amount,credited_at FROM public.v3_wallet_entries
            WHERE beneficiary=b.user_id AND bucket IN ('affiliate','override')
            ORDER BY credited_at DESC,bucket LIMIT 30
          ) c),'[]'::json) AS history
        FROM public.v3_member_balances b WHERE b.user_id=${user.id}`
      if(!balance)return new Response(null,{status:403})
      return Response.json(balance,{headers:{'Cache-Control':'private, no-store'}})
    }catch{return new Response(null,{status:503})}
  }
  const page=Number(new URL(req.url).searchParams.get('page')??1)
  if(!Number.isSafeInteger(page)||page<1||page>1000000) return new Response(null,{status:400})
  // One snapshot for summary and details. Never post simulated amounts to wallets.
  const [report]=await prisma.$queryRaw<object[]>`
    WITH history AS (
      SELECT u.username, o.outlet, o.quantity, o.unit_price, o.request_id,
        greatest(c.paid_at,c.completed_at) AS purchased,
        c.reversed_at IS NOT NULL AS reversed,
        e.amount+coalesce(rev.amount,0) AS affiliate,
        e.override_amount+coalesce(rev.override_amount,0) AS sponsorship,
        e.pool_amount+coalesce(rev.pool_amount,0) AS contribution
      FROM v3_affiliate_events e JOIN users u ON u.id=e.buyer_id
      JOIN v3_preview_orders o ON o.member_id=e.buyer_id AND o.request_id=e.request_id
      JOIN v3_preview_receipts c ON c.member_id=o.member_id AND c.request_id=o.request_id
      LEFT JOIN v3_affiliate_events rev ON rev.buyer_id=e.buyer_id AND rev.request_id=e.request_id AND rev.event_kind='reversal'
      WHERE e.sponsor_id=${user.id} AND e.event_kind='sale'
    ), pool AS (
      SELECT * FROM v3_monthly_performance WHERE sponsor_id=${user.id}
      AND period=date_trunc('month',now() AT TIME ZONE 'Asia/Manila')::date
    )
    SELECT m.verified_bottles>=5 AS unlocked,
      (SELECT count(*)::int FROM history) AS count,
      (SELECT coalesce(sum(affiliate),0)::text FROM history) AS affiliate,
      (SELECT coalesce(sum(sponsorship),0)::text FROM history) AS sponsorship,
      (SELECT coalesce(sum(centavos),0)::text FROM v3_pool_awards WHERE member_id=m.user_id) AS awarded,
      (SELECT json_build_object('directs',active_directs,'bottles',bottles,'shares',shares,
        'estimate',estimated_centavos,'funded',funded) FROM pool) AS pool,
      (SELECT json_agg(a) FROM (SELECT to_char(period,'YYYY-MM') AS period,shares,centavos
        FROM v3_pool_awards WHERE member_id=m.user_id ORDER BY period DESC LIMIT 12) a) AS awards,
      coalesce((SELECT json_agg(t) FROM (
         SELECT username,outlet,quantity,unit_price,purchased,reversed,affiliate+sponsorship AS reward,contribution FROM history
         ORDER BY purchased DESC,username,request_id LIMIT 10 OFFSET ${(page-1)*10}
      ) t),'[]'::json) AS rows
    FROM v3_memberships m WHERE m.user_id=${user.id}`
  if(!report)return new Response(null,{status:403})
  return Response.json(report,{headers:{'Cache-Control':'private, no-store'}})
}
