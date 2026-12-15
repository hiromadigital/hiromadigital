BEGIN;
DO $$
DECLARE b text; ref uuid:=gen_random_uuid(); sale uuid; n int; price int; stock int; step int;
BEGIN
 IF current_database()<>'hiroma_v3_stage' OR EXISTS(SELECT FROM v3_city_entries) THEN RAISE EXCEPTION 'Fresh demo only'; END IF;
 SELECT m.user_id INTO STRICT b FROM v3_memberships m JOIN v3_referrals r USING(user_id)
 WHERE verified_bottles=0 AND m.user_id LIKE 'v3_%' AND approved_tier IS NULL LIMIT 1;
 SELECT quantity INTO STRICT stock FROM inventory WHERE owner_id='preview_tacloban' AND product_id='preview_athena';
 INSERT INTO v3_city_load_requests VALUES(ref,'preview_tacloban',270,'DEMO-TEST01');
 FOR step IN 0..2 LOOP
  IF step=1 THEN
   INSERT INTO v3_city_reviews VALUES(ref,'preview_main',true);
   BEGIN
    INSERT INTO v3_city_reviews VALUES(ref,'preview_main',true);
    RAISE EXCEPTION 'Duplicate approved';
   EXCEPTION WHEN unique_violation THEN NULL; END;
  END IF;
  n:=CASE WHEN step=2 THEN 1 ELSE 5 END;
  price:=CASE WHEN step=2 THEN 219 ELSE 249 END;
  sale:=gen_random_uuid();
  BEGIN
   INSERT INTO v3_preview_orders(member_id,request_id,product_id,scent,quantity,outlet,unit_price,payment_method,fulfillment_notes)
    VALUES(b,sale,'preview_athena','ATHENA',n,'Tacloban City Distributor',price,'cash_on_pickup','In-store POS');
   INSERT INTO v3_preview_receipts(member_id,request_id,paid_at,completed_at) VALUES(b,sale,clock_timestamp(),clock_timestamp());
   INSERT INTO v3_pos_sales(request_id,member_id,owner_id,proof_hash,verified_after)
    VALUES(sale,b,'preview_tacloban',repeat(md5(sale::text),2),CASE WHEN n=5 THEN 5 ELSE 6 END);
   IF step=0 THEN RAISE EXCEPTION 'Overspend'; END IF;
  EXCEPTION WHEN raise_exception THEN
   IF step<>0 OR SQLERRM<>'V3_INSUFFICIENT_LOAD' THEN RAISE; END IF;
  END;
  IF step=0 AND (EXISTS(SELECT FROM v3_affiliate_events WHERE request_id=sale)
    OR (SELECT verified_bottles FROM v3_memberships WHERE user_id=b)<>0
    OR (SELECT quantity FROM inventory WHERE owner_id='preview_tacloban' AND product_id='preview_athena')<>stock)
   THEN RAISE EXCEPTION 'Partial sale'; END IF;
 END LOOP;
 IF (SELECT pesos FROM v3_city_balance)<>0 OR NOT EXISTS(SELECT FROM v3_city_report WHERE delta=-250 AND affiliate=250 AND retained=0)
 OR NOT EXISTS(SELECT FROM v3_city_report WHERE delta=-20 AND override=10 AND pool=10 AND retained=0)
 THEN RAISE EXCEPTION 'Wrong split'; END IF;
 UPDATE v3_preview_receipts SET reversed_at=clock_timestamp() WHERE request_id=sale AND member_id=b;
 IF (SELECT pesos FROM v3_city_balance)<>20 OR (SELECT sum(delta) FROM v3_city_entries)<>20 OR
 NOT EXISTS(SELECT FROM v3_city_report WHERE delta=20 AND override=-10 AND pool=-10 AND retained=0)
 THEN RAISE EXCEPTION 'Wrong reversal'; END IF;
 sale:=gen_random_uuid();
 INSERT INTO v3_preview_orders(member_id,request_id,product_id,scent,quantity,outlet,unit_price,payment_method,fulfillment_notes)
 VALUES(b,sale,'preview_hades','HADES',1,'Sogod Branch',219,'cash_on_pickup','In-store POS');
 INSERT INTO v3_preview_receipts(member_id,request_id,paid_at,completed_at) VALUES(b,sale,clock_timestamp(),clock_timestamp());
 INSERT INTO v3_pos_sales(request_id,member_id,owner_id,proof_hash,verified_after)
 VALUES(sale,b,'preview_sogod',repeat(md5(sale::text),2),6);
 IF (SELECT pesos FROM v3_city_balance)<>20 OR EXISTS(SELECT FROM v3_city_entries WHERE receipt=sale)
 THEN RAISE EXCEPTION 'Branch charged'; END IF;
END $$;
ROLLBACK;
