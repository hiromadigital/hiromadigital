import type { PrismaClient } from '@prisma/client'
import { memberActivation } from './memberActivation'

export type Receipt = {
  id:string; placed:Date; seller:string; username:string; kind:string; address:string
  registration:boolean; total:number; reference:string|null; stamps:number; progress:number|null
  items:{name:string; quantity:number; price:number; subtotal:number}[]
}

export async function purchaseHistory(db:PrismaClient, buyer:string, page:number) {
  const membership = await memberActivation(db,buyer)
  if (!membership) return null
  const rows = await db.$queryRaw<Receipt[]>`
    WITH purchases AS (
      SELECT f.id::text AS id, f.city_dist_id AS outlet, f.paid_at AS placed,
        true AS registration, f.customer_payment AS total, NULL::text AS reference,
        1 AS stamps, 1 AS progress, f.pin_id
      FROM public.member_activation m
      JOIN public.registration_financials f ON f.pin_id=m.pin_id AND f.reseller_id=m.user_id
      WHERE m.user_id=${buyer}
      UNION ALL
      SELECT o.id,o.seller_id,o.created_at,false,o.total_amount,o.order_number,
        coalesce(a.bottles,0),a.progress_after,NULL
      FROM public.orders o
      LEFT JOIN public.activation_purchases a ON a.order_id=o.id AND a.user_id=o.buyer_id
      WHERE o.buyer_id=${buyer} AND o.status='delivered' AND o.payment_status='paid'
      ORDER BY placed DESC,id DESC LIMIT 11 OFFSET ${(page-1)*10}
    )
    SELECT b.id,b.placed,b.registration,b.total::float8,b.reference,b.stamps,b.progress,
      coalesce(nullif(d.fulfillment_outlet_name,''),u.full_name) AS seller,u.username,
      CASE WHEN u.role='admin' THEN 'Hiroma Main' WHEN d.dist_level='branch' THEN 'Hiroma Branch'
        ELSE 'City Distributor' END AS kind,
      coalesce(nullif(concat_ws(', ',nullif(d.fulfillment_outlet_address,''),
        nullif(d.fulfillment_outlet_barangay_name,''),nullif(d.fulfillment_outlet_city_muni_name,''),
        nullif(d.fulfillment_outlet_province_name,'')),''),'') AS address,
      CASE WHEN b.registration THEN (
        SELECT jsonb_agg(jsonb_build_object('name',p.name,'quantity',r.quantity,'price',b.total,'subtotal',b.total))
        FROM (
          SELECT item->>'product_id' AS product_id,(item->>'quantity')::integer AS quantity
          FROM public.registration_pin_fulfillments f, jsonb_array_elements(f.snapshot->'products') item
          WHERE f.pin_id=b.pin_id
          UNION ALL
          SELECT s.product_id,s.quantity FROM public.pin_registration_product_snapshots s
          WHERE s.pin_id=b.pin_id AND NOT EXISTS (
            SELECT 1 FROM public.registration_pin_fulfillments f WHERE f.pin_id=b.pin_id
          )
        ) r JOIN public.products p ON p.id=r.product_id
      ) ELSE (
        SELECT jsonb_agg(jsonb_build_object('name',p.name,'quantity',i.quantity,'price',i.unit_price,'subtotal',i.subtotal) ORDER BY p.name)
        FROM public.order_items i JOIN public.products p ON p.id=i.product_id WHERE i.order_id=b.id
      ) END AS items
    FROM purchases b JOIN public.users u ON u.id=b.outlet
    LEFT JOIN public.distributor_profiles d ON d.user_id=b.outlet
    ORDER BY b.placed DESC,b.id DESC`
  return { membership, receipts:rows.slice(0,10), more:rows.length>10 }
}
