-- Disposable fixture, no persistent credits or identity records.
BEGIN;
DO $$
DECLARE
 p date:='2024-01-01';
 stamp timestamptz:='2024-01-12 12:00+08';
 mid text; seq integer; b text; s text; rid uuid; last_id uuid; num integer;
BEGIN
 IF current_database()<>'hiroma_v3_stage' THEN RAISE EXCEPTION 'Local only'; END IF;
 UPDATE inventory SET quantity=101,reserved_quantity=1 WHERE owner_id='preview_sogod' AND product_id='preview_apollo';
 FOR i IN 1..14 LOOP
   b:='fixture_'||i;
   INSERT INTO member_id_sequences(year,last_sequence) VALUES(2024,1)
   ON CONFLICT(year) DO UPDATE SET last_sequence=member_id_sequences.last_sequence+1 RETURNING last_sequence INTO seq;
   mid:='HRM-2024-'||lpad(seq::text,6,'0');
   INSERT INTO member_id_issuances(member_id,year,sequence,evidence_source,allocated_at)
    VALUES(mid,2024,seq,'runtime_allocation',stamp);
   INSERT INTO users(id,username,full_name,mobile,password_hash,role,member_id,created_at)
    VALUES(b,b,b,'0901000'||lpad(i::text,4,'0'),'!','reseller',mid,stamp);
   INSERT INTO v3_memberships(user_id,verified_bottles) VALUES(b,5);
 END LOOP;
 UPDATE v3_memberships SET approved_tier=CASE WHEN user_id='fixture_2' THEN 'dealer' ELSE 'reseller' END,
   approved_by='fixture_3',approved_at=stamp WHERE user_id IN ('fixture_1','fixture_2','fixture_4');
 FOR i IN 4..14 LOOP
   b:='fixture_'||i;
   s:=CASE WHEN i<=8 THEN 'fixture_1' WHEN i<=13 THEN 'fixture_2' ELSE 'fixture_3' END;
   INSERT INTO v3_referrals(user_id,sponsor_id,verified_email,mobile,verified_at)
    VALUES(b,s,b||'@example.test','0901000'||lpad(i::text,4,'0'),stamp);
   rid:=gen_random_uuid();
   num:=CASE WHEN i=13 THEN 3 WHEN i=14 THEN 1 ELSE 2 END;
   INSERT INTO v3_preview_orders(member_id,request_id,product_id,scent,quantity,outlet,unit_price,payment_method,created_at)
   VALUES(b,rid,'preview_apollo','Apollo',num,'Sogod Branch',CASE WHEN i=4 THEN 199 ELSE 219 END,'cash_on_pickup',stamp);
   IF i=4 THEN
     BEGIN
       INSERT INTO v3_preview_receipts(member_id,request_id,paid_at,completed_at) VALUES(b,rid,stamp,stamp);
       RAISE EXCEPTION 'Unchecked reseller order credited';
     EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Verify genuine%' THEN RAISE; END IF; END;
     INSERT INTO v3_retail_checks(member_id,request_id) VALUES(b,rid);
     last_id:=rid;
   END IF;
   INSERT INTO v3_preview_receipts(member_id,request_id,paid_at,completed_at) VALUES(b,rid,stamp,stamp);
 END LOOP;
 IF EXISTS(SELECT FROM v3_monthly_performance WHERE period=p AND shares>0) THEN RAISE EXCEPTION 'Missing KYC'; END IF;
 INSERT INTO v3_pool_clearance(period,member_id,kyc_approved,good_standing)
 VALUES(p,'fixture_1',true,true),(p,'fixture_2',true,true),(p,'fixture_3',true,true);
 IF (SELECT sum(override_amount) FROM v3_affiliate_events WHERE sponsor_id='fixture_1') IS DISTINCT FROM 100::bigint
  OR (SELECT sum(pool_amount) FROM v3_affiliate_events WHERE sponsor_id LIKE 'fixture_%') IS DISTINCT FROM 220::bigint
 THEN RAISE EXCEPTION 'Repeat allocation failed'; END IF;
 PERFORM v3_close_month(p);
 PERFORM v3_close_month(p);
 IF (SELECT count(*) FROM v3_pool_awards WHERE period=p)<>2
  OR (SELECT centavos FROM v3_pool_awards WHERE period=p AND member_id='fixture_1') IS DISTINCT FROM 10476::bigint
  OR (SELECT centavos FROM v3_pool_awards WHERE period=p AND member_id='fixture_2') IS DISTINCT FROM 11524::bigint
 THEN RAISE EXCEPTION 'Proportional settlement or replay failed'; END IF;
 BEGIN
  UPDATE v3_preview_receipts SET reversed_at=now() WHERE request_id=last_id;
  RAISE EXCEPTION 'Closed month changed';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Pool period closed%' THEN RAISE; END IF; END;
END $$;
ROLLBACK;
