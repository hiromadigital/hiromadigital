import {Prisma} from '@prisma/client'

// Source records are the history. Only read markers need a new write.
function feed(id:string){
  return Prisma.sql`
    WITH sales AS (
      SELECT s.ticket,s.units,s.price,s.approved,coalesce(s.reviewed_at,s.submitted_at) stamp,p.name
      FROM v3_sales_history s JOIN products p ON p.id=s.product_id WHERE buyer_id=${id}
    ), events(key,stamp,title,message,target,seen) AS (
      SELECT 'ref:'||r.user_id,r.verified_at,'New direct referral',
        '@'||u.username||' registered through your affiliate link.','referrals',false
        FROM v3_referrals r JOIN users u ON u.id=r.user_id WHERE r.sponsor_id=${id}
      UNION ALL
      SELECT 'sale:'||ticket||':'||coalesce(approved::text,'pending'),stamp,
        CASE WHEN approved THEN 'Purchase verified' WHEN approved IS NULL THEN 'Purchase pending review' ELSE 'Purchase rejected' END,
        units||' × '||name||' · ₱'||(units*price)||CASE WHEN approved=false THEN '. Contact the outlet before paying again.' ELSE '' END,
        'purchases',false FROM sales
      UNION ALL
      SELECT 'reward:'||s.ticket,o.settled_at,
        CASE WHEN o.affiliate>0 THEN 'Affiliate reward' ELSE 'Sponsorship override' END,
        'You earned ₱'||(o.affiliate+o.sponsor_override)||' from a verified purchase. View your balance in My Wallet.',
        'wallet',false FROM v3_retail_receipts o JOIN v3_sales_history s ON s.payment_ref=o.payment_ref
        WHERE o.sponsor_id=${id} AND s.approved AND o.affiliate+o.sponsor_override>0
      UNION ALL
      SELECT 'loyalty',min(stamp),'Loyalty pricing unlocked',
        'You completed five verified bottles. Enjoy ₱219 per bottle from bottle six.','purchases',false
        FROM (SELECT stamp,sum(units) OVER (ORDER BY stamp,ticket) n FROM sales WHERE approved) t
        WHERE n>=5 HAVING count(*)>0
      UNION ALL
      SELECT 'tier:'||approved_tier||':'||extract(epoch from approved_at),approved_at,'Membership approved',
        CASE WHEN approved_tier='reseller' THEN 'You are now a Business Reseller.' ELSE 'You are now an Authorized Dealer.' END,
        'progress',false FROM v3_memberships WHERE user_id=${id} AND approved_tier IS NOT NULL AND approved_at IS NOT NULL
      UNION ALL
      SELECT 'account:'||id,created_at,title,message,CASE WHEN type='kyc' THEN 'verification' WHEN type='starter_update' THEN 'upgrade' WHEN type='starter_paid' THEN 'purchases' ELSE 'settings' END,read_at IS NOT NULL FROM notifications WHERE user_id=${id}
    ), inbox AS (
      SELECT md5(key) id,stamp,title,message,target,(seen OR r.event_id IS NOT NULL) AS seen
      FROM events LEFT JOIN v3_notification_reads r ON r.user_id=${id} AND r.event_id=md5(key)
    )`
}

export function notificationPage(id:string,page:number,unread:boolean){
  return Prisma.sql`${feed(id)}, filtered AS (SELECT * FROM inbox WHERE NOT ${unread} OR NOT seen)
    SELECT jsonb_build_object('unread',(SELECT count(*) FROM inbox WHERE NOT seen),
      'total',(SELECT count(*) FROM filtered),'rows',coalesce((SELECT jsonb_agg(t ORDER BY stamp DESC,id)
        FROM (SELECT * FROM filtered ORDER BY stamp DESC,id LIMIT 10 OFFSET ${(page-1)*10}) t),'[]'::jsonb)) report`
}

export function readNotifications(id:string,event:string|null){
  return Prisma.sql`${feed(id)} INSERT INTO v3_notification_reads(user_id,event_id)
    SELECT ${id},id FROM inbox WHERE NOT seen AND (${event}::text IS NULL OR id=${event})
    ON CONFLICT DO NOTHING`
}
