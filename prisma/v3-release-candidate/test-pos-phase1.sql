-- Append inside the migration transaction in a disposable local clone only.
DO $$
DECLARE city text:='preview_tacloban'; branch text:='preview_sogod'; sku text:='preview_athena';
 buyer text; request uuid; seller text; price integer; qty integer; ref text;
BEGIN
 IF current_database()<>'hiroma_v3_stage' THEN RAISE EXCEPTION 'Local only'; END IF;
 SELECT m.user_id INTO STRICT buyer FROM v3_memberships m JOIN v3_referrals r USING(user_id)
 JOIN users u ON u.id=m.user_id WHERE verified_bottles=0 AND u.status='active' AND NOT u.login_disabled LIMIT 1;
 UPDATE users SET login_disabled=false WHERE id IN (city,branch,'preview_main');
 INSERT INTO distributor_profiles(id,user_id,dist_level,coverage_area,is_active,region_code,province_code,city_muni_code)
 VALUES('testcity',city,'city','Tacloban',true,'08','0837','083747'),('testbranch',branch,'branch','Sogod',true,'08','0864','086417');
 UPDATE products SET price=249,city_price=179,cost_price=110,reseller_price=199 WHERE id=sku;
 UPDATE inventory SET quantity=8,reserved_quantity=1 WHERE owner_id IN (branch,city) AND product_id=sku;
 INSERT INTO v3_bottle_catalog VALUES(sku,219,true);
 BEGIN
  PERFORM v3_post_bottle_order(gen_random_uuid(),city,buyer,sku,1,249,'TEST01');
  RAISE EXCEPTION 'Pilot default open';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Outlet not enabled' THEN RAISE; END IF; END;
 UPDATE v3_memberships SET verified_bottles=0 WHERE user_id=(SELECT sponsor_id FROM v3_referrals WHERE user_id=buyer);
 INSERT INTO v3_pilot_outlets VALUES(city,true),(branch,true);
 FOR step IN 1..4 LOOP
  request:=gen_random_uuid();ref:='MOCK00'||step;
  qty:=CASE WHEN step=1 THEN 5 ELSE 1 END;
  price:=CASE WHEN step=1 THEN 249 WHEN step=4 THEN 199 ELSE 219 END;
  seller:=CASE WHEN step=3 THEN branch ELSE city END;
  IF step=4 THEN
   UPDATE v3_memberships SET approved_tier='reseller',approved_at=clock_timestamp(),approved_by='preview_main' WHERE user_id=buyer;
  END IF;
  BEGIN
   PERFORM v3_post_bottle_order(request,seller,buyer,sku,qty,price*qty,ref);
   RAISE EXCEPTION 'Missing proof accepted';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Missing verified payment or handover' THEN RAISE; END IF; END;

  IF step IN (1,2,4) THEN
   IF step=1 THEN
    INSERT INTO v3_funding_ledger(account,owner_id,reference,actor_id,delta)
    VALUES('city_load',city,'credit:short','preview_main',249);
   END IF;
   BEGIN
    INSERT INTO v3_handover_evidence VALUES(request,ref,seller,buyer,sku,qty,price*qty,'preview_main',clock_timestamp(),clock_timestamp(),step=4);
    RAISE EXCEPTION 'No funding';
   EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT IN ('Insufficient city_load','Insufficient company_reserve') THEN RAISE; END IF; END;
   IF EXISTS(SELECT FROM v3_handover_evidence WHERE ticket=request)
     OR EXISTS(SELECT FROM v3_reward_credits WHERE order_id=request)
     OR EXISTS(SELECT FROM v3_funding_ledger WHERE reference='sale:'||request)
     OR (SELECT quantity FROM inventory WHERE product_id=sku AND owner_id=city)<>(CASE WHEN step=1 THEN 8 WHEN step=2 THEN 3 ELSE 2 END)
     THEN RAISE EXCEPTION 'Failed sale left side effects'; END IF;
   INSERT INTO v3_funding_ledger(account,owner_id,reference,actor_id,delta)
   VALUES(CASE WHEN step IN (1,2) THEN 'city_load' ELSE 'company_reserve' END,city,'credit:'||ref,'preview_main',CASE WHEN step=1 THEN 1 ELSE 20 END);
  END IF;
  IF step=2 THEN
   UPDATE inventory SET reserved_quantity=quantity WHERE owner_id=city AND product_id=sku;
   BEGIN
    INSERT INTO v3_handover_evidence VALUES(request,ref,seller,buyer,sku,qty,price*qty,'preview_main',clock_timestamp(),clock_timestamp(),step=4);
    RAISE EXCEPTION 'Oversold';
   EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Insufficient sellable stock' THEN RAISE; END IF; END;
   UPDATE inventory SET reserved_quantity=1 WHERE owner_id=city AND product_id=sku;
  END IF;
  INSERT INTO v3_handover_evidence VALUES(request,ref,seller,buyer,sku,qty,price*qty,'preview_main',clock_timestamp(),clock_timestamp(),step=4);
  PERFORM v3_post_bottle_order(request,seller,buyer,sku,qty,price*qty,ref);
  BEGIN
   PERFORM v3_post_bottle_order(request,seller,buyer,sku,qty,price*qty+1,ref);
   RAISE EXCEPTION 'Bad replay';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Conflicting replay' THEN RAISE; END IF; END;
  IF step=1 AND NOT EXISTS(SELECT FROM v3_member_balances WHERE user_id=(SELECT sponsor_id FROM v3_referrals WHERE user_id=buyer)
     AND verified_bottles=0 AND earned=250 AND pending=250 AND available=0)
    THEN RAISE EXCEPTION 'Pending affiliate credits mismatch'; END IF;
 END LOOP;
 UPDATE v3_memberships SET verified_bottles=5 WHERE user_id=(SELECT sponsor_id FROM v3_referrals WHERE user_id=buyer);
 IF NOT EXISTS(SELECT FROM v3_member_balances WHERE user_id=(SELECT sponsor_id FROM v3_referrals WHERE user_id=buyer)
      AND earned=280 AND pending=0 AND available=280) THEN RAISE EXCEPTION 'Unlock mismatch'; END IF;
 IF (SELECT verified_bottles FROM v3_memberships WHERE user_id=buyer)<>8
 OR (SELECT count(*) FROM v3_reward_credits)<>7
 OR (SELECT sum(amount) FROM v3_reward_credits WHERE beneficiary IS NULL)<>30
 OR (SELECT sum(amount) FROM v3_reward_credits WHERE beneficiary=(SELECT sponsor_id FROM v3_referrals WHERE user_id=buyer))<>280
 OR (SELECT sum(delta) FROM v3_funding_ledger)<>0
 OR (SELECT quantity FROM inventory WHERE owner_id=city AND product_id=sku)<>1
 OR NOT EXISTS(SELECT FROM v3_bottle_orders WHERE tier='reseller' AND company_funding=20 AND load_debit=0 AND city_price-unit_cost-company_funding=49)
 OR NOT EXISTS(SELECT FROM v3_bottle_orders WHERE outlet_type='branch' AND load_debit=0)
 OR NOT EXISTS(SELECT FROM v3_bottle_orders HAVING count(*)=4 AND sum(affiliate)=250 AND sum(sponsor_override)=30 AND sum(nationwide_pool)=30)
 THEN RAISE EXCEPTION 'Settlement mismatch'; END IF;
END $$;
ROLLBACK;
