-- Apply after retail-settlement.sql. Keep City load separate from company reserves.
BEGIN;
SET LOCAL search_path=public;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='20s';
ALTER TABLE v3_sale_submissions
 DROP CONSTRAINT v3_sale_submissions_price_check,
 ADD CONSTRAINT v3_sale_submissions_price_check CHECK(price IN (249,219) OR (price=199 AND units>=5)),
 ADD COLUMN retail_checked boolean NOT NULL DEFAULT false;
GRANT UPDATE(retail_checked) ON v3_sale_submissions TO hiroma_app_runtime;
CREATE OR REPLACE VIEW v3_checkout_outlets AS
 SELECT u.id,u.username,d.dist_level::text channel,
 CASE WHEN d.dist_level='city' THEN
 (SELECT coalesce(sum(delta),0) FROM v3_funding_ledger WHERE owner_id=u.id AND account='city_load')
 -(SELECT coalesce(sum(units*(price-199)),0) FROM v3_sale_submissions WHERE outlet_id=u.id AND approved IS NULL)
 END AS balance,
 CASE WHEN d.dist_level='city' THEN
 (SELECT coalesce(sum(delta),0) FROM v3_funding_ledger WHERE owner_id=u.id AND account='company_reserve')
 -(SELECT coalesce(sum(units*20),0) FROM v3_sale_submissions WHERE outlet_id=u.id AND approved IS NULL AND price=199)
 END AS company_available
 FROM users u JOIN distributor_profiles d ON d.user_id=u.id JOIN v3_pilot_outlets o ON o.outlet_id=u.id
 WHERE o.enabled AND d.is_active AND d.dist_level IN ('city','branch') AND u.role='city' AND u.status='active' AND NOT u.login_disabled;

CREATE OR REPLACE FUNCTION v3_check_submission() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE outlet v3_checkout_outlets%ROWTYPE; n integer; tier text;
BEGIN
 IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'Require read committed'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('v3funds:'||NEW.outlet_id,0));
 IF TG_OP='UPDATE' THEN
  IF OLD.approved IS NOT NULL OR NEW.approved IS NULL OR
    (to_jsonb(NEW)-'approved'-'reviewer'-'retail_checked')<>(to_jsonb(OLD)-'approved'-'reviewer'-'retail_checked')
    OR NOT EXISTS(SELECT FROM users WHERE id=NEW.reviewer AND role='admin' AND status='active' AND NOT login_disabled)
    OR NEW.reviewer IN (NEW.buyer_id,NEW.outlet_id)
    THEN RAISE EXCEPTION 'Invalid review'; END IF;
  IF NEW.retail_checked IS DISTINCT FROM (NEW.approved AND NEW.price=199)
    THEN RAISE EXCEPTION 'Reseller verification required'; END IF;
  NEW.reviewed_at:=clock_timestamp();
  UPDATE inventory SET reserved_quantity=reserved_quantity-NEW.units,updated_at=clock_timestamp()
    WHERE owner_id=NEW.outlet_id AND product_id=NEW.product_id AND reserved_quantity>=NEW.units;
  IF NOT FOUND THEN RAISE EXCEPTION 'Stock reservation missing'; END IF;
  IF NOT NEW.approved THEN RETURN NEW; END IF;
 ELSE
  IF NEW.retail_checked OR NEW.approved IS NOT NULL OR NEW.reviewer IS NOT NULL OR NEW.reviewed_at IS NOT NULL THEN RAISE EXCEPTION 'Pending only'; END IF;
  NEW.submitted_at:=clock_timestamp();
 END IF;
 SELECT * INTO STRICT outlet FROM v3_checkout_outlets WHERE id=NEW.outlet_id AND channel=NEW.channel;
 SELECT m.verified_bottles,m.approved_tier INTO STRICT n,tier FROM v3_memberships m JOIN users u ON u.id=m.user_id JOIN v3_referrals r ON r.user_id=u.id
 WHERE u.id=NEW.buyer_id AND u.status='active' AND NOT u.login_disabled AND u.role='reseller' AND (m.approved_tier IS NULL OR
   (m.approved_tier='reseller' AND m.approved_at<=NEW.submitted_at AND m.verified_bottles>=5 AND NEW.units>=5))
 AND r.sponsor_id<>u.id AND r.verified_at<=NEW.submitted_at
 AND EXISTS(SELECT FROM users sponsor WHERE sponsor.id=r.sponsor_id AND sponsor.role='reseller' AND sponsor.status='active' AND NOT sponsor.login_disabled) FOR UPDATE OF m;
 IF NEW.price<>(CASE WHEN tier='reseller' THEN 199 WHEN n<5 THEN 249 ELSE 219 END) OR (n<5 AND n+NEW.units>5) THEN RAISE EXCEPTION 'Split at fifth bottle'; END IF;
 PERFORM 1 FROM products WHERE id=NEW.product_id FOR SHARE;
 IF NOT EXISTS(SELECT FROM v3_checkout_stock WHERE owner_id=NEW.outlet_id AND id=NEW.product_id
  AND available>=CASE WHEN TG_OP='INSERT' THEN NEW.units ELSE 0 END) THEN RAISE EXCEPTION 'Stock or price changed'; END IF;
 IF NEW.price=199 AND NEW.channel='city' AND outlet.company_available<
    (CASE WHEN TG_OP='INSERT' THEN NEW.units*20 ELSE 0 END)
 THEN RAISE EXCEPTION 'Insufficient company reserve'; END IF;
 IF outlet.balance<(CASE WHEN TG_OP='INSERT' THEN NEW.units*(NEW.price-199) ELSE 0 END) THEN RAISE EXCEPTION 'Insufficient city_load'; END IF;
 IF TG_OP='INSERT' THEN
  IF NOT EXISTS(SELECT FROM walk_in_member_scan_proofs WHERE token_hash=NEW.proof_hash
    AND distributor_id=NEW.outlet_id AND reseller_id=NEW.buyer_id AND used_at IS NOT NULL
    AND expires_at>clock_timestamp()) THEN RAISE EXCEPTION 'Scan proof missing'; END IF;
  UPDATE inventory SET reserved_quantity=reserved_quantity+NEW.units,updated_at=clock_timestamp()
   WHERE owner_id=NEW.outlet_id AND product_id=NEW.product_id AND quantity-reserved_quantity>=NEW.units;
  IF NOT FOUND THEN RAISE EXCEPTION 'Stock changed'; END IF;
 ELSE
  INSERT INTO v3_handover_evidence(ticket,payment_ref,outlet_id,buyer_id,product_id,units,amount,checked_by,paid_at,delivered_at,retail_checked)
  VALUES(NEW.ticket,NEW.payment_ref,NEW.outlet_id,NEW.buyer_id,NEW.product_id,NEW.units,NEW.price*NEW.units,NEW.reviewer,NEW.submitted_at,NEW.submitted_at,NEW.retail_checked);
 END IF;
 RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION public.v3_post_bottle_order(
 ticket uuid, outlet text, buyer text, sku text, qty integer, paid numeric, evidence text
) RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE
 old_order v3_bottle_orders%ROWTYPE; m v3_memberships%ROWTYPE; p products%ROWTYPE;
 sponsor text; channel text; kind text; loyalty numeric; price numeric; budget numeric;
 debit numeric:=0; source text; available numeric; remaining integer; ref text:=upper(trim(evidence));
BEGIN
 IF ticket IS NULL OR qty IS NULL OR qty NOT BETWEEN 1 AND 10 OR paid IS NULL OR paid<=0
    OR ref IS NULL OR ref !~ '^[A-Z0-9_-]{6,100}$' THEN RAISE EXCEPTION 'Invalid receipt'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('v3receipt:'||ticket,0));
 SELECT * INTO old_order FROM v3_bottle_orders WHERE id=ticket;
 IF FOUND THEN
  IF (old_order.outlet_id,old_order.member_id,old_order.product_id,old_order.units,old_order.total,old_order.payment_ref)
    IS DISTINCT FROM (outlet,buyer,sku,qty,paid,ref) THEN RAISE EXCEPTION 'Conflicting replay'; END IF;
  RETURN ticket;
 END IF;
 PERFORM 1 FROM v3_pilot_outlets WHERE outlet_id=outlet AND enabled FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Outlet not enabled'; END IF;
 SELECT d.dist_level::text INTO STRICT channel FROM users u JOIN distributor_profiles d ON d.user_id=u.id
 WHERE u.id=outlet AND u.role='city' AND u.status='active' AND NOT u.login_disabled
   AND d.is_active AND d.dist_level IN ('city','branch') FOR SHARE OF u,d;
 SELECT * INTO STRICT m FROM v3_memberships WHERE user_id=buyer FOR UPDATE;
 SELECT r.sponsor_id INTO STRICT sponsor FROM v3_referrals r JOIN users u ON u.id=r.user_id
 WHERE u.id=buyer AND u.role='reseller' AND u.status='active' AND NOT u.login_disabled
 AND r.sponsor_id<>buyer AND r.verified_at<=clock_timestamp() FOR SHARE OF r,u;
 SELECT * INTO STRICT p FROM products WHERE id=sku AND type='physical' AND is_active FOR SHARE;
 SELECT loyalty_price INTO STRICT loyalty FROM v3_bottle_catalog WHERE product_id=sku AND enabled FOR SHARE;
 IF p.price IS DISTINCT FROM 249 OR loyalty IS DISTINCT FROM 219 OR p.reseller_price IS DISTINCT FROM 199
   THEN RAISE EXCEPTION 'Review V3 launch pricing'; END IF;
 IF NOT (p.price>loyalty AND loyalty>p.reseller_price AND p.reseller_price>p.city_price AND p.city_price>p.cost_price AND p.cost_price>0)
 THEN RAISE EXCEPTION 'Review catalog prices'; END IF;
 IF m.approved_tier IS NOT NULL AND
    (m.approved_tier<>'reseller' OR m.verified_bottles<5 OR qty<5)
 THEN RAISE EXCEPTION 'Invalid wholesale tier or quantity'; END IF;
 IF m.verified_bottles<5 THEN
  IF m.verified_bottles+qty>5 THEN RAISE EXCEPTION 'Split at fifth bottle'; END IF;
  kind:='registered'; price:=p.price; budget:=50*qty;
 ELSIF m.approved_tier='reseller' THEN
  IF m.approved_at IS NULL OR m.approved_at>clock_timestamp() THEN RAISE EXCEPTION 'Invalid approval'; END IF;
  kind:='reseller'; price:=p.reseller_price; budget:=20*qty;
 ELSE
  kind:='loyalty'; price:=loyalty; budget:=20*qty;
 END IF;
 IF paid<>price*qty THEN RAISE EXCEPTION 'Price changed'; END IF;
 PERFORM 1 FROM v3_handover_evidence h JOIN users a ON a.id=h.checked_by
 JOIN v3_referrals r ON r.user_id=h.buyer_id
 WHERE h.ticket=v3_post_bottle_order.ticket AND h.payment_ref=ref AND h.outlet_id=outlet AND h.buyer_id=buyer
 AND h.product_id=sku AND h.units=qty AND h.amount=paid AND a.role='admin' AND a.status='active' AND NOT a.login_disabled
 AND least(h.paid_at,h.delivered_at)>=r.verified_at AND greatest(h.paid_at,h.delivered_at)<=clock_timestamp()
 AND (kind<>'reseller' OR (h.retail_checked AND h.paid_at>=m.approved_at)) FOR SHARE OF h,a;
 IF NOT FOUND THEN RAISE EXCEPTION 'Missing verified payment or handover'; END IF;
 IF channel='city' THEN
  IF kind='reseller' THEN
   source:='company_reserve';
   IF (p.city_price-p.cost_price)*qty<budget THEN RAISE EXCEPTION 'Insufficient company margin'; END IF;
  ELSE
   source:='city_load'; debit:=(price-p.reseller_price)*qty;
   IF debit<>budget THEN RAISE EXCEPTION 'Unbalanced price revision'; END IF;
  END IF;
  -- Serialize competing withdrawals. Only READ COMMITTED obtains a fresh sum after waiting.
  IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'Require read committed'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('v3funds:'||outlet,0));
  SELECT coalesce(sum(delta),0) INTO available FROM v3_funding_ledger WHERE owner_id=outlet AND account=source;
  IF available<budget THEN RAISE EXCEPTION 'Insufficient %',source; END IF;
  INSERT INTO v3_funding_ledger(account,owner_id,reference,actor_id,delta) VALUES(source,outlet,'sale:'||ticket,outlet,-budget);
 ELSIF (price-p.cost_price)*qty<budget THEN RAISE EXCEPTION 'Insufficient branch margin';
 END IF;
 UPDATE inventory SET quantity=quantity-qty,updated_at=clock_timestamp()
 WHERE product_id=sku AND owner_id=outlet AND quantity-reserved_quantity>=qty RETURNING quantity INTO remaining;
 IF NOT FOUND THEN RAISE EXCEPTION 'Insufficient sellable stock'; END IF;
 UPDATE v3_memberships SET verified_bottles=verified_bottles+qty WHERE user_id=buyer;
 INSERT INTO v3_bottle_orders(id,payment_ref,outlet_id,outlet_type,member_id,sponsor_id,product_id,tier,units,
 verified_after,stock_after,unit_price,city_price,unit_cost,load_debit,company_funding,affiliate,sponsor_override,nationwide_pool)
 VALUES(ticket,ref,outlet,channel,buyer,sponsor,sku,kind,qty,m.verified_bottles+qty,remaining,price,p.city_price,p.cost_price,
 debit,budget-debit,CASE WHEN kind='registered' THEN budget ELSE 0 END,
 CASE WHEN kind='registered' THEN 0 ELSE 10*qty END,CASE WHEN kind='registered' THEN 0 ELSE 10*qty END);
 RETURN ticket;
END $$;
COMMIT;
