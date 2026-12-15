import {Prisma} from '@prisma/client'

export type RewardRow={
  stamp:string; ref:string; sponsor:string; buyer:string; outlet:string; units:number
  affiliate:number; direct:number; pool:number; reversed:boolean
}
export type RewardReport={
  entries:RewardRow[]; bottles:number; affiliate:number; direct:number; pool:number
  reversals:number; count:number; awarded:number; closed:boolean; shares:number
}
export function rewardQuery(stage:boolean,pool:boolean,month:string,page:number){
  const source=stage?Prisma.sql`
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
  const awards=stage&&pool?Prisma.sql`
    SELECT EXISTS(SELECT FROM v3_pool_closes WHERE period=start_day) closed,
      coalesce((SELECT sum(centavos) FROM v3_pool_awards WHERE period=start_day),0)/100.0 awarded,
      coalesce((SELECT shares FROM v3_pool_closes WHERE period=start_day),
      (SELECT sum(shares) FROM v3_monthly_performance WHERE period=start_day),0) shares FROM period`:
      Prisma.sql`SELECT false closed,0 awarded,0 shares`
  return Prisma.sql`
    WITH period AS (SELECT ${month+'-01'}::date start_day), source AS (${source}), awards AS (${awards}),
    filtered AS (
      SELECT src.* FROM source src CROSS JOIN period
      WHERE occurred>=start_day::timestamp AT TIME ZONE 'Asia/Manila'
        AND occurred<(start_day+interval '1 month') AT TIME ZONE 'Asia/Manila'
        AND ${pool?Prisma.sql`pool>0`:Prisma.sql`direct+affiliate>0`}
    ), totals AS (
      SELECT count(*) count,count(*) FILTER(WHERE reversed) reversals,
        coalesce(sum(units) FILTER(WHERE NOT reversed),0) bottles,
        coalesce(sum(affiliate) FILTER(WHERE NOT reversed),0) affiliate,
        coalesce(sum(direct) FILTER(WHERE NOT reversed),0) direct,
        coalesce(sum(pool) FILTER(WHERE NOT reversed),0) pool
      FROM filtered
    ), entries AS (
      SELECT to_char(f.occurred AT TIME ZONE 'Asia/Manila','Mon DD · HH24:MI') stamp,
       f.occurred,f.ref,s.username sponsor,b.username buyer,f.outlet,f.units,f.affiliate,f.direct,f.pool,f.reversed
      FROM filtered f JOIN users s ON s.id=f.sponsor_id JOIN users b ON b.id=f.buyer_id
      ORDER BY occurred DESC,ref DESC LIMIT 20 OFFSET ${(page-1)*20}
    )
    SELECT to_jsonb(totals)||to_jsonb(awards)||jsonb_build_object('entries',coalesce(
      (SELECT jsonb_agg(entries ORDER BY occurred DESC,ref DESC) FROM entries),'[]'::jsonb)) report FROM totals,awards`
}
