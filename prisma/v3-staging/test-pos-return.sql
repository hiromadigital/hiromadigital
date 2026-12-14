-- Run after scripts/v3-pos-local-check.cjs on the disposable clone only.
BEGIN;
DO $$
DECLARE b text; r uuid; initial integer;
BEGIN
 IF current_database()<>'hiroma_v3_stage' THEN RAISE EXCEPTION 'Local only'; END IF;
 SELECT s.member_id,s.request_id,m.verified_bottles INTO STRICT b,r,initial
 FROM v3_pos_sales s JOIN v3_memberships m ON m.user_id=s.member_id
 JOIN v3_preview_orders o USING(member_id,request_id)
 WHERE o.unit_price=219 AND o.quantity=1 ORDER BY s.created_at DESC LIMIT 1;
 UPDATE v3_preview_receipts SET reversed_at=clock_timestamp() WHERE member_id=b AND request_id=r;
 IF (SELECT verified_bottles FROM v3_memberships WHERE user_id=b)<>initial-1 OR
    NOT EXISTS(SELECT FROM v3_stock_holds WHERE member_id=b AND request_id=r AND state='return_review') OR
    (SELECT sum(override_amount) FROM v3_affiliate_events WHERE buyer_id=b AND request_id=r)<>0 OR
    (SELECT sum(pool_amount) FROM v3_affiliate_events WHERE buyer_id=b AND request_id=r)<>0
 THEN RAISE EXCEPTION 'Refund not reconciled'; END IF;
 BEGIN
   UPDATE v3_preview_receipts SET reversed_at=clock_timestamp() WHERE member_id=b AND request_id=r;
   RAISE EXCEPTION 'Duplicate refund accepted';
 EXCEPTION WHEN raise_exception THEN
   IF SQLERRM<>'Invalid reversal' THEN RAISE; END IF;
 END;
END $$;
ROLLBACK;
