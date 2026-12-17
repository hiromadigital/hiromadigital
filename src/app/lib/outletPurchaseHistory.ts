import {Prisma} from '@prisma/client'

export type Purchase={
  receipt:string;name:string;units:number;price:number;submitted_at:string;approved:boolean|null
  channel:'city'|'branch';outlet:string;method:'cash'|'gcash';savings:number
}
export type PurchaseReport={bottles:number;spent:number;saved:number;total:number;rows:Purchase[]}
export const purchasePageSize=10

export function purchaseHistory(buyer:string,page:number){
  // Historical V3 outlet rates. A reseller discount is not a loyalty saving.
  return Prisma.sql`
    WITH purchases AS (
      SELECT CASE WHEN s.method='cash' THEN s.payment_ref ELSE s.ticket::text END receipt,
        p.name,s.units,s.price,s.submitted_at,s.approved,s.channel,u.username outlet,s.method,
        CASE WHEN s.approved AND s.price=219 THEN (249-219)*s.units ELSE 0 END savings
      FROM v3_sale_submissions s
      JOIN products p ON p.id=s.product_id JOIN users u ON u.id=s.outlet_id
      WHERE s.buyer_id=${buyer}
    )
    SELECT jsonb_build_object(
      'bottles',coalesce(sum(units) FILTER(WHERE approved),0),
      'spent',coalesce(sum(units*price) FILTER(WHERE approved),0),
      'saved',coalesce(sum(savings),0),'total',count(*),
      'rows',coalesce((SELECT jsonb_agg(t ORDER BY submitted_at DESC,receipt) FROM
        (SELECT * FROM purchases ORDER BY submitted_at DESC,receipt LIMIT ${purchasePageSize} OFFSET ${(page-1)*purchasePageSize}) t
      ),'[]'::jsonb)
    ) report FROM purchases`
}
