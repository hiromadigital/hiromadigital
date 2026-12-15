import {Prisma} from '@prisma/client'

export type RewardRow={
  stamp:string; ref:string; sponsor:string; buyer:string; outlet:string; units:number
  affiliate:number; direct:number; pool:number; reversed:boolean
}
export type PoolMember={username:string;bottles:number;directs:number;shares:number;centavos:number}
export type MonthlyReserve={
  sold:number;affiliate_units:number;override_units:number;pool_units:number
  affiliate:number;direct:number;pool:number;commissions:number;reserved:number
}
export type RewardReport={
  monthly:MonthlyReserve
  members?:PoolMember[];qualified?:number;participants?:number;accumulated?:number
  entries:RewardRow[]; bottles:number; affiliate:number; direct:number; pool:number
  reversals:number; count:number; awarded:number; closed:boolean; shares:number
}
export function rewardQuery(stage:boolean,pool:boolean,month:string,page:number,live=false,memberPage=1){
  const source=live?Prisma.sql`
    SELECT o.settled_at occurred,o.payment_ref ref,o.sponsor_id,o.member_id buyer_id,d.username outlet,
      o.units,o.affiliate,o.sponsor_override direct,o.nationwide_pool pool,false reversed
    FROM v3_retail_receipts o JOIN users d ON d.id=o.outlet_id`:stage?Prisma.sql`
    SELECT greatest(c.paid_at,c.completed_at) occurred,e.request_id ref,e.sponsor_id,e.buyer_id,o.outlet,
      e.quantity units,e.amount affiliate,e.override_amount direct,e.pool_amount pool,c.reversed_at IS NOT NULL reversed
    FROM v3_affiliate_events e JOIN v3_preview_orders o ON o.request_id=e.request_id AND o.member_id=e.buyer_id
    JOIN v3_preview_receipts c ON c.request_id=o.request_id AND c.member_id=o.member_id
    WHERE e.event_kind='sale'`:Prisma.sql`
    SELECT o.settled_at occurred,o.id ref,o.sponsor_id,o.member_id buyer_id,d.username outlet,o.units,
      coalesce(a.amount,0) affiliate,coalesce(s.amount,0) direct,coalesce(p.amount,0) pool,false reversed
    FROM v3_bottle_orders o JOIN users d ON d.id=o.outlet_id
    LEFT JOIN v3_reward_credits a ON a.order_id=o.id AND a.bucket='affiliate'
    LEFT JOIN v3_reward_credits s ON s.order_id=o.id AND s.bucket='override'
    LEFT JOIN v3_reward_credits p ON p.order_id=o.id AND p.bucket='pool'`
  // Reporting only. Allocate residual centavos deterministically for a reconciled estimate.
  const progress=live&&pool?Prisma.sql`
    volume AS (
      SELECT m.user_id,u.username,count(DISTINCT r.buyer_id) directs,coalesce(sum(r.units),0) bottles
      FROM v3_memberships m JOIN users u ON u.id=m.user_id CROSS JOIN period
      LEFT JOIN source r ON r.sponsor_id=m.user_id AND r.occurred>=m.approved_at
        AND r.occurred>=start_day::timestamp AT TIME ZONE 'Asia/Manila'
        AND r.occurred<(start_day+interval '1 month') AT TIME ZONE 'Asia/Manila'
      WHERE m.approved_tier='reseller' AND m.approved_at<=now()
        AND m.approved_at<(start_day+interval '1 month') AT TIME ZONE 'Asia/Manila'
        AND u.status='active' AND NOT u.login_disabled AND u.role='reseller'
      GROUP BY m.user_id,u.username
    ), weights AS (
      SELECT *,greatest(bottles-10,0) shares FROM volume
    ), amounts AS (
      SELECT *,sum(shares) OVER () total_shares,(SELECT pool FROM totals)*100 fund FROM weights
    ), allocation AS (
      SELECT *,coalesce(div(fund*shares,nullif(total_shares,0)),0) base,
        row_number() OVER(ORDER BY mod(fund*shares,nullif(total_shares,0)) DESC,user_id) priority
      FROM amounts
    ), projected AS (
      SELECT username,directs,bottles,shares,base+CASE WHEN shares>0 AND priority<=fund-sum(base) OVER () THEN 1 ELSE 0 END centavos
      FROM allocation
    ),`:Prisma.empty
  const awards=live&&pool?Prisma.sql`
    SELECT false closed,0 awarded,coalesce(sum(shares),0) shares,count(*) participants,
      count(*) FILTER(WHERE bottles>=10) qualified,(SELECT coalesce(sum(pool),0) FROM source) accumulated,
      coalesce((SELECT jsonb_agg(p ORDER BY bottles DESC,username) FROM
        (SELECT * FROM projected ORDER BY bottles DESC,username LIMIT 20 OFFSET ${(memberPage-1)*20}) p),'[]'::jsonb) members
    FROM projected`:stage&&pool?Prisma.sql`
    SELECT EXISTS(SELECT FROM v3_pool_closes WHERE period=start_day) closed,
      coalesce((SELECT sum(centavos) FROM v3_pool_awards WHERE period=start_day),0)/100.0 awarded,
      coalesce((SELECT shares FROM v3_pool_closes WHERE period=start_day),
      (SELECT sum(shares) FROM v3_monthly_performance WHERE period=start_day),0) shares FROM period`:
      Prisma.sql`SELECT false closed,0 awarded,0 shares`
  return Prisma.sql`
    WITH period AS (SELECT ${month+'-01'}::date start_day), source AS (${source}),
    monthly_sales AS (
      SELECT src.* FROM source src CROSS JOIN period
      WHERE occurred>=start_day::timestamp AT TIME ZONE 'Asia/Manila'
        AND occurred<(start_day+interval '1 month') AT TIME ZONE 'Asia/Manila'
    ), monthly AS (
      SELECT coalesce(sum(units),0) sold,
        coalesce(sum(units) FILTER(WHERE affiliate>0),0) affiliate_units,
        coalesce(sum(units) FILTER(WHERE direct>0),0) override_units,
        coalesce(sum(units) FILTER(WHERE pool>0),0) pool_units,
        coalesce(sum(affiliate),0) affiliate,coalesce(sum(direct),0) direct,coalesce(sum(pool),0) pool,
        coalesce(sum(affiliate+direct),0) commissions,
        coalesce(sum(affiliate+direct+pool),0) reserved
      FROM monthly_sales WHERE NOT reversed
    ), filtered AS (
      SELECT * FROM monthly_sales WHERE ${pool?Prisma.sql`pool>0`:Prisma.sql`direct+affiliate>0`}
    ), totals AS (
      SELECT count(*) count,count(*) FILTER(WHERE reversed) reversals,
        coalesce(sum(units) FILTER(WHERE NOT reversed),0) bottles,
        coalesce(sum(affiliate) FILTER(WHERE NOT reversed),0) affiliate,
        coalesce(sum(direct) FILTER(WHERE NOT reversed),0) direct,
        coalesce(sum(pool) FILTER(WHERE NOT reversed),0) pool
      FROM filtered
    ), ${progress} awards AS (${awards}), entries AS (
      SELECT to_char(f.occurred AT TIME ZONE 'Asia/Manila','Mon DD · HH24:MI') stamp,
       f.occurred,f.ref,s.username sponsor,b.username buyer,f.outlet,f.units,f.affiliate,f.direct,f.pool,f.reversed
      FROM filtered f JOIN users s ON s.id=f.sponsor_id JOIN users b ON b.id=f.buyer_id
      ORDER BY occurred DESC,ref DESC LIMIT 20 OFFSET ${(page-1)*20}
    )
    SELECT to_jsonb(totals)||to_jsonb(awards)||jsonb_build_object('monthly',to_jsonb(monthly),'entries',coalesce(
      (SELECT jsonb_agg(entries ORDER BY occurred DESC,ref DESC) FROM entries),'[]'::jsonb)) report FROM totals,awards,monthly`
}
