-- Run with psql -v ON_ERROR_STOP=1 after demo-stock.sql and 08, with a registered demo referral.
BEGIN;
DO $$
DECLARE
 b text; s text; a uuid:=gen_random_uuid(); c uuid:=gen_random_uuid(); d uuid:=gen_random_uuid();
 before_count int;
BEGIN
 IF current_database()<>'hiroma_v3_stage' THEN RAISE EXCEPTION 'Local only'; END IF;
 UPDATE inventory SET quantity=101,reserved_quantity=1 WHERE owner_id='preview_sogod' AND product_id='preview_apollo';
 SELECT r.user_id,r.sponsor_id INTO STRICT b,s FROM v3_referrals r JOIN v3_memberships m ON m.user_id=r.user_id
 WHERE m.verified_bottles=0 AND NOT EXISTS (SELECT FROM v3_affiliate_events WHERE buyer_id=r.user_id) LIMIT 1;
 SELECT count(*) INTO before_count FROM wallet_ledger_entries;
 INSERT INTO v3_preview_orders(member_id,request_id,product_id,scent,quantity,outlet,unit_price,payment_method)
 VALUES(b,a,'preview_apollo','Apollo',4,'Sogod Branch',249,'cash_on_pickup'),
 (b,c,'preview_apollo','Apollo',1,'Sogod Branch',249,'cash_on_pickup'),
 (b,d,'preview_apollo','Apollo',1,'Sogod Branch',219,'cash_on_pickup');
 IF EXISTS(SELECT FROM v3_affiliate_events WHERE buyer_id=b) THEN RAISE EXCEPTION 'Unpaid reward'; END IF;
 BEGIN
  INSERT INTO v3_preview_receipts(member_id,request_id,paid_at,completed_at) VALUES(b,d,now(),now());
  RAISE EXCEPTION 'Early discount accepted';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Refresh loyalty%' THEN RAISE; END IF; END;
 INSERT INTO v3_preview_receipts(member_id,request_id,paid_at,completed_at) VALUES(b,a,now(),now());
 INSERT INTO v3_preview_receipts(member_id,request_id,paid_at,completed_at) VALUES(b,a,now(),now()) ON CONFLICT DO NOTHING;
 IF (SELECT verified_bottles FROM v3_memberships WHERE user_id=b)<>4 OR
  (SELECT sum(amount) FROM v3_affiliate_events WHERE buyer_id=b AND sponsor_id=s) IS DISTINCT FROM 200::bigint
 THEN RAISE EXCEPTION 'First four or replay failed'; END IF;
 INSERT INTO v3_preview_receipts(member_id,request_id,paid_at,completed_at) VALUES(b,c,now(),now());
 IF NOT EXISTS (SELECT FROM inventory WHERE owner_id='preview_sogod' AND product_id='preview_apollo' AND quantity=96 AND reserved_quantity=2) THEN RAISE EXCEPTION 'Stock mismatch'; END IF;
 IF (SELECT verified_bottles FROM v3_memberships WHERE user_id=b)<>5 THEN RAISE EXCEPTION 'Activation failed'; END IF;
 INSERT INTO v3_preview_receipts(member_id,request_id,paid_at,completed_at) VALUES(b,d,now(),now());
 IF (SELECT sum(amount) FROM v3_affiliate_events WHERE buyer_id=b AND sponsor_id=s) IS DISTINCT FROM 250::bigint
 OR EXISTS(SELECT FROM v3_affiliate_events WHERE buyer_id=b AND sponsor_id<>s)
 THEN RAISE EXCEPTION 'First-five cap or sponsor failed'; END IF;
 UPDATE v3_preview_receipts SET reversed_at=now() WHERE member_id=b AND request_id=d;
 UPDATE v3_preview_receipts SET reversed_at=now() WHERE member_id=b AND request_id=c;
 IF (SELECT verified_bottles FROM v3_memberships WHERE user_id=b)<>4 OR
   (SELECT sum(amount) FROM v3_affiliate_events WHERE buyer_id=b) IS DISTINCT FROM 200::bigint
 OR (SELECT count(*) FROM wallet_ledger_entries)<>before_count THEN RAISE EXCEPTION 'Reversal or isolation failed'; END IF;
END $$;
ROLLBACK;
