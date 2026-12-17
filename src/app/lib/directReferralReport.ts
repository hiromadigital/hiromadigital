import {Prisma} from '@prisma/client'

// The signed-in sponsor is always the scope, including for a single buyer's receipts.
export function referralReport(userId:string,page:number,search:string,buyer:string,wallet=false){
  const scope=Prisma.sql`SELECT u.username,u.full_name,r.verified_at,r.user_id,m.approved_tier,m.verified_bottles
    FROM v3_referrals r JOIN users u ON u.id=r.user_id JOIN v3_memberships m ON m.user_id=r.user_id
    WHERE r.sponsor_id=${userId}`
  if(buyer||wallet)return Prisma.sql`
    WITH receipts AS (
      SELECT o.settled_at,o.units,o.affiliate,o.sponsor_override,o.nationwide_pool,o.payment_ref,
        d.username,d.full_name,p.name product,s.price,s.channel,outlet.username outlet,
        coalesce(b.verified_bottles>=5,false) available
      FROM (${scope}) d JOIN v3_retail_receipts o ON o.member_id=d.user_id AND o.sponsor_id=${userId}
      JOIN v3_sale_submissions s ON s.payment_ref=o.payment_ref AND s.buyer_id=o.member_id
        AND s.outlet_id=o.outlet_id AND s.approved
      JOIN products p ON p.id=s.product_id
      JOIN users outlet ON outlet.id=o.outlet_id
      LEFT JOIN v3_member_balances b ON b.user_id=o.sponsor_id
      WHERE ${wallet?Prisma.sql`o.affiliate+o.sponsor_override>0`:Prisma.sql`d.username=${buyer}`}
    )
    SELECT jsonb_build_object('total',(SELECT count(*) FROM receipts),'rows',coalesce((
      SELECT jsonb_agg(to_jsonb(t)-'payment_ref' ORDER BY t.settled_at DESC,t.payment_ref) FROM
        (SELECT * FROM receipts ORDER BY settled_at DESC,payment_ref LIMIT 10 OFFSET ${(page-1)*10}) t
    ),'[]'::jsonb)) report`
  return Prisma.sql`
    WITH direct AS (${scope}), purchases AS (
      SELECT member_id,sum(units) bottles,sum(affiliate+sponsor_override) earned
      FROM v3_retail_receipts WHERE sponsor_id=${userId} GROUP BY member_id
    ), members AS (
      SELECT d.username,d.full_name,d.verified_at,d.approved_tier,d.verified_bottles,
        coalesce(p.bottles,0) bottles,coalesce(p.earned,0) earned
      FROM direct d LEFT JOIN purchases p ON p.member_id=d.user_id
    ), matched AS (
      SELECT * FROM members WHERE strpos(lower(concat_ws(' ',username,full_name)),lower(${search}))>0
    )
    SELECT jsonb_build_object('registered',count(*),'bottles',coalesce(sum(bottles),0),
      'earned',coalesce(sum(earned),0),'total',(SELECT count(*) FROM matched),
      'rows',coalesce((SELECT jsonb_agg(t ORDER BY verified_at DESC,username) FROM
        (SELECT * FROM matched ORDER BY verified_at DESC,username LIMIT 10 OFFSET ${(page-1)*10}) t
      ),'[]'::jsonb)) report FROM members`
}

export function sponsorRewards(userId:string){
  return Prisma.sql`
    WITH sales AS (
      SELECT o.settled_at created_at,u.username,o.affiliate,o.sponsor_override,o.units
      FROM v3_retail_receipts o JOIN users u ON u.id=o.member_id WHERE o.sponsor_id=${userId}
    )
    SELECT coalesce(sum(affiliate+sponsor_override),0)::text earned,
      coalesce(sum(affiliate),0)::int affiliate,coalesce(sum(sponsor_override),0)::int override,
      (SELECT count(*)::int FROM v3_referrals WHERE sponsor_id=${userId}) directs,
      coalesce((SELECT jsonb_agg(t ORDER BY created_at DESC) FROM (
        SELECT created_at,CASE WHEN affiliate>0 AND sponsor_override>0 THEN 'combined' WHEN affiliate>0 THEN 'affiliate' ELSE 'override' END type,
          affiliate+sponsor_override amount,jsonb_build_object('username',username) source_user,units
        FROM sales WHERE affiliate+sponsor_override>0 ORDER BY created_at DESC LIMIT 5
      ) t),'[]'::jsonb) recent FROM sales`
}
