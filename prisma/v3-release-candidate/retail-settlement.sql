-- Verified retail checkout. Requires the registration and read-only rewards releases.
-- No legacy order, payout or inventory imports. Outlets and SKUs start disabled.
BEGIN;
SET LOCAL search_path=public;
SET LOCAL statement_timeout='25s';
SET LOCAL lock_timeout='3s';
DO $$ BEGIN
 IF EXISTS(SELECT FROM public.v3_reward_credits) OR NOT EXISTS(
 SELECT FROM pg_constraint WHERE conrelid='public.v3_reward_credits'::regclass AND conname='v3_credit_writes_disabled')
 THEN RAISE EXCEPTION 'Expected empty read-only credit journal'; END IF;
END $$;
CREATE TABLE public.v3_bottle_catalog(
 product_id text PRIMARY KEY REFERENCES public.products(id),
 loyalty_price numeric(10,2) NOT NULL CHECK(loyalty_price>0),
 enabled boolean NOT NULL DEFAULT false
);
-- Separate from earnings and legacy load. Positive entries require a verified funding reference.
CREATE TABLE public.v3_funding_ledger(
 seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 account text NOT NULL CHECK(account IN ('city_load','company_reserve')),
 owner_id text NOT NULL REFERENCES public.users(id),
 reference text NOT NULL UNIQUE CHECK(length(trim(reference))>=6),
 actor_id text NOT NULL REFERENCES public.users(id),
 delta numeric(14,2) NOT NULL CHECK(delta<>0),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK((delta>0 AND reference LIKE 'credit:%') OR (delta<0 AND reference LIKE 'sale:%'))
);
CREATE INDEX v3_funding_owner ON public.v3_funding_ledger(owner_id,account);
-- Separate order journal to avoid legacy commerce triggers. A row is a paid, delivered receipt.
CREATE TABLE public.v3_bottle_orders(
 id uuid PRIMARY KEY, payment_ref text NOT NULL UNIQUE CHECK(length(trim(payment_ref)) BETWEEN 6 AND 100),
 outlet_id text NOT NULL REFERENCES public.users(id), outlet_type text NOT NULL CHECK(outlet_type IN ('city','branch')),
 member_id text NOT NULL REFERENCES public.v3_memberships(user_id),
 sponsor_id text NOT NULL REFERENCES public.users(id) CHECK(sponsor_id<>member_id),
 product_id text NOT NULL REFERENCES public.v3_bottle_catalog(product_id),
 tier text NOT NULL CHECK(tier IN ('registered','loyalty','reseller')),
 units integer NOT NULL CHECK(units BETWEEN 1 AND 10), verified_after integer NOT NULL CHECK(verified_after>=units),
 stock_after integer NOT NULL CHECK(stock_after>=0),
 unit_price numeric(10,2) NOT NULL, city_price numeric(10,2) NOT NULL, unit_cost numeric(10,2) NOT NULL,
 total numeric(12,2) GENERATED ALWAYS AS (units*unit_price) STORED,
 load_debit numeric(12,2) NOT NULL CHECK(load_debit>=0),
 company_funding numeric(12,2) NOT NULL CHECK(company_funding>=0),
 affiliate integer NOT NULL, sponsor_override integer NOT NULL, nationwide_pool integer NOT NULL,
 settled_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(affiliate=CASE WHEN tier='registered' THEN 50*units ELSE 0 END),
 CHECK(sponsor_override=CASE WHEN tier='registered' THEN 0 ELSE 10*units END),
 CHECK(nationwide_pool=sponsor_override),
 CHECK(load_debit+company_funding=affiliate+sponsor_override+nationwide_pool),
 CHECK(outlet_type='city' OR load_debit=0)
);
CREATE INDEX v3_bottle_member ON public.v3_bottle_orders(member_id,settled_at);
CREATE INDEX v3_bottle_sponsor ON public.v3_bottle_orders(sponsor_id,settled_at);
CREATE FUNCTION public.v3_lock_journal() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Immutable V3 journal'; END $$;
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON public.v3_funding_ledger FOR EACH ROW EXECUTE FUNCTION public.v3_lock_journal();
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON public.v3_bottle_orders FOR EACH ROW EXECUTE FUNCTION public.v3_lock_journal();

-- Immutable V3 subledger. No legacy wallet or payout is touched.
-- Each credit requires a verified order.
ALTER TABLE public.v3_reward_credits
 ADD FOREIGN KEY(order_id) REFERENCES public.v3_bottle_orders(id),
 DROP CONSTRAINT v3_credit_writes_disabled;
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON public.v3_reward_credits FOR EACH ROW EXECUTE FUNCTION public.v3_lock_journal();
CREATE FUNCTION public.v3_record_rewards() RETURNS trigger LANGUAGE plpgsql
 SECURITY INVOKER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 INSERT INTO v3_reward_credits(order_id,bucket,beneficiary,amount)
 SELECT NEW.id,bucket,recipient,pesos FROM (VALUES
   ('affiliate',NEW.sponsor_id,NEW.affiliate),
   ('override',NEW.sponsor_id,NEW.sponsor_override),
   ('pool',NULL::text,NEW.nationwide_pool)
 ) AS allocations(bucket,recipient,pesos) WHERE pesos>0;
 IF (SELECT sum(amount) FROM v3_reward_credits WHERE order_id=NEW.id) IS DISTINCT FROM NEW.load_debit+NEW.company_funding
 THEN RAISE EXCEPTION 'Reward funding mismatch'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER book_rewards AFTER INSERT ON public.v3_bottle_orders FOR EACH ROW EXECUTE FUNCTION public.v3_record_rewards();
REVOKE ALL ON FUNCTION public.v3_record_rewards() FROM PUBLIC;
-- An empty allowlist keeps all outlets disabled until an independent pilot release.
CREATE TABLE public.v3_pilot_outlets(
 outlet_id text PRIMARY KEY REFERENCES public.users(id),
 enabled boolean NOT NULL DEFAULT false
);
-- Phase 2 verifier owns this table. The seller cannot write their own evidence.
CREATE TABLE public.v3_handover_evidence(
 ticket uuid PRIMARY KEY, payment_ref text UNIQUE NOT NULL, outlet_id text NOT NULL REFERENCES users(id),
 buyer_id text NOT NULL REFERENCES users(id), product_id text NOT NULL REFERENCES products(id),
 units integer NOT NULL CHECK(units BETWEEN 1 AND 10), amount numeric(12,2) NOT NULL CHECK(amount>0),
 checked_by text NOT NULL REFERENCES users(id) CHECK(checked_by<>buyer_id AND checked_by<>outlet_id),
 paid_at timestamptz NOT NULL, delivered_at timestamptz NOT NULL, retail_checked boolean NOT NULL DEFAULT false
);
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON public.v3_handover_evidence FOR EACH ROW EXECUTE FUNCTION public.v3_lock_journal();
ALTER TABLE public.v3_bottle_orders ADD FOREIGN KEY(id) REFERENCES public.v3_handover_evidence(ticket);

-- Called only by the trusted settlement worker after payment and handover verification.
-- One SKU per receipt. Use the same durable payment reference and request ID on retries.
CREATE FUNCTION public.v3_post_bottle_order(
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
 IF m.approved_tier IS NOT NULL THEN RAISE EXCEPTION 'Wholesale excluded'; END IF;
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
-- Only a trusted payment verifier can supply the evidence, never a browser-provided paid flag.
-- Payment, handover, stock, load, sponsor allocations and progress commit or fail together.
CREATE FUNCTION public.v3_on_handover() RETURNS trigger LANGUAGE plpgsql
 SECURITY INVOKER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 PERFORM public.v3_post_bottle_order(NEW.ticket,NEW.outlet_id,NEW.buyer_id,NEW.product_id,NEW.units,NEW.amount,NEW.payment_ref);
 RETURN NEW;
END $$;
CREATE TRIGGER post_after_handover AFTER INSERT ON public.v3_handover_evidence
 FOR EACH ROW EXECUTE FUNCTION public.v3_on_handover();
REVOKE ALL ON FUNCTION public.v3_on_handover() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.v3_post_bottle_order(uuid,text,text,text,integer,numeric,text) FROM PUBLIC;
DO $$ DECLARE t text; r text; BEGIN
 FOREACH t IN ARRAY ARRAY['v3_pilot_outlets','v3_handover_evidence','v3_bottle_catalog','v3_funding_ledger','v3_bottle_orders'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC',t);
  FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role','hiroma_app_runtime') LOOP
   EXECUTE format('REVOKE ALL ON public.%I FROM %I',t,r);
   EXECUTE format('REVOKE ALL ON FUNCTION public.v3_post_bottle_order(uuid,text,text,text,integer,numeric,text) FROM %I',r);
  END LOOP;
 END LOOP;
END $$;
CREATE TABLE public.v3_sale_submissions(
 ticket uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 proof_hash text NOT NULL UNIQUE,
 payment_ref text UNIQUE NOT NULL CHECK(payment_ref ~ '^[A-Z0-9_-]{6,100}$'),
 method text NOT NULL CHECK(method IN ('cash','gcash')),
 outlet_id text NOT NULL REFERENCES v3_pilot_outlets,
 buyer_id text NOT NULL REFERENCES v3_memberships,
 product_id text NOT NULL REFERENCES v3_bottle_catalog,
 units integer NOT NULL CHECK(units BETWEEN 1 AND 10),
 price integer NOT NULL CHECK(price IN (249,219)),
 channel text NOT NULL CHECK(channel IN ('city','branch')),
 submitted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 approved boolean, reviewer text REFERENCES users(id), reviewed_at timestamptz
);
CREATE UNIQUE INDEX v3_pending_buyer ON v3_sale_submissions(buyer_id) WHERE approved IS NULL;
CREATE INDEX v3_pending_stock ON v3_sale_submissions(outlet_id,product_id) WHERE approved IS NULL;
ALTER TABLE v3_sale_submissions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON v3_sale_submissions FROM PUBLIC,hiroma_app_runtime;
CREATE VIEW v3_checkout_outlets AS
 SELECT u.id,u.username,d.dist_level::text channel,
 CASE WHEN d.dist_level='city' THEN
 (SELECT coalesce(sum(delta),0) FROM v3_funding_ledger WHERE owner_id=u.id AND account='city_load')
 -(SELECT coalesce(sum(units*(price-199)),0) FROM v3_sale_submissions WHERE outlet_id=u.id AND approved IS NULL)
 END AS balance
 FROM users u JOIN distributor_profiles d ON d.user_id=u.id JOIN v3_pilot_outlets o ON o.outlet_id=u.id
 WHERE o.enabled AND d.is_active AND d.dist_level IN ('city','branch') AND u.role='city' AND u.status='active' AND NOT u.login_disabled;
CREATE VIEW v3_checkout_stock AS
 SELECT i.owner_id,p.id,p.name,i.quantity-i.reserved_quantity AS available
 FROM inventory i JOIN products p ON p.id=i.product_id JOIN v3_bottle_catalog c ON c.product_id=p.id
 WHERE p.type='physical' AND p.is_active AND c.enabled AND p.price=249 AND c.loyalty_price=219
 AND p.reseller_price=199 AND p.city_price=179 AND p.cost_price=110;
REVOKE ALL ON v3_checkout_stock,v3_checkout_outlets FROM PUBLIC,hiroma_app_runtime;
CREATE FUNCTION v3_check_submission() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE outlet v3_checkout_outlets%ROWTYPE; n integer;
BEGIN
 IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'Require read committed'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('v3funds:'||NEW.outlet_id,0));
 IF TG_OP='UPDATE' THEN
  IF OLD.approved IS NOT NULL OR NEW.approved IS NULL OR
    (to_jsonb(NEW)-'approved'-'reviewer')<>(to_jsonb(OLD)-'approved'-'reviewer')
    OR NOT EXISTS(SELECT FROM users WHERE id=NEW.reviewer AND role='admin' AND status='active' AND NOT login_disabled)
    OR NEW.reviewer IN (NEW.buyer_id,NEW.outlet_id)
    THEN RAISE EXCEPTION 'Invalid review'; END IF;
  NEW.reviewed_at:=clock_timestamp();
  UPDATE inventory SET reserved_quantity=reserved_quantity-NEW.units,updated_at=clock_timestamp()
    WHERE owner_id=NEW.outlet_id AND product_id=NEW.product_id AND reserved_quantity>=NEW.units;
  IF NOT FOUND THEN RAISE EXCEPTION 'Stock reservation missing'; END IF;
  IF NOT NEW.approved THEN RETURN NEW; END IF;
 ELSE
  IF NEW.approved IS NOT NULL OR NEW.reviewer IS NOT NULL OR NEW.reviewed_at IS NOT NULL THEN RAISE EXCEPTION 'Pending only'; END IF;
  NEW.submitted_at:=clock_timestamp();
 END IF;
 SELECT * INTO STRICT outlet FROM v3_checkout_outlets WHERE id=NEW.outlet_id AND channel=NEW.channel;
 SELECT m.verified_bottles INTO STRICT n FROM v3_memberships m JOIN users u ON u.id=m.user_id JOIN v3_referrals r ON r.user_id=u.id
 WHERE u.id=NEW.buyer_id AND u.status='active' AND NOT u.login_disabled AND u.role='reseller' AND m.approved_tier IS NULL
 AND r.sponsor_id<>u.id AND r.verified_at<=NEW.submitted_at
 AND EXISTS(SELECT FROM users sponsor WHERE sponsor.id=r.sponsor_id AND sponsor.role='reseller' AND sponsor.status='active' AND NOT sponsor.login_disabled) FOR UPDATE OF m;
 IF NEW.price<>(CASE WHEN n<5 THEN 249 ELSE 219 END) OR (n<5 AND n+NEW.units>5) THEN RAISE EXCEPTION 'Split at fifth bottle'; END IF;
 PERFORM 1 FROM products WHERE id=NEW.product_id FOR SHARE;
 IF NOT EXISTS(SELECT FROM v3_checkout_stock WHERE owner_id=NEW.outlet_id AND id=NEW.product_id
  AND available>=CASE WHEN TG_OP='INSERT' THEN NEW.units ELSE 0 END) THEN RAISE EXCEPTION 'Stock or price changed'; END IF;
 IF outlet.balance<(CASE WHEN TG_OP='INSERT' THEN NEW.units*(NEW.price-199) ELSE 0 END) THEN RAISE EXCEPTION 'Insufficient city_load'; END IF;
 IF TG_OP='INSERT' THEN
  IF NOT EXISTS(SELECT FROM walk_in_member_scan_proofs WHERE token_hash=NEW.proof_hash
    AND distributor_id=NEW.outlet_id AND reseller_id=NEW.buyer_id AND used_at IS NOT NULL
    AND expires_at>clock_timestamp()) THEN RAISE EXCEPTION 'Scan proof missing'; END IF;
  UPDATE inventory SET reserved_quantity=reserved_quantity+NEW.units,updated_at=clock_timestamp()
   WHERE owner_id=NEW.outlet_id AND product_id=NEW.product_id AND quantity-reserved_quantity>=NEW.units;
  IF NOT FOUND THEN RAISE EXCEPTION 'Stock changed'; END IF;
 ELSE
  INSERT INTO v3_handover_evidence(ticket,payment_ref,outlet_id,buyer_id,product_id,units,amount,checked_by,paid_at,delivered_at)
  VALUES(NEW.ticket,NEW.payment_ref,NEW.outlet_id,NEW.buyer_id,NEW.product_id,NEW.units,NEW.price*NEW.units,NEW.reviewer,NEW.submitted_at,NEW.submitted_at);
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER verify_submission BEFORE INSERT OR UPDATE ON v3_sale_submissions FOR EACH ROW EXECUTE FUNCTION v3_check_submission();
CREATE TRIGGER keep_submission BEFORE DELETE ON v3_sale_submissions FOR EACH ROW EXECUTE FUNCTION v3_lock_journal();
-- Payment references are shared by load and checkout. A payment can fund only one.
CREATE TABLE v3_payment_keys(reference text PRIMARY KEY);
CREATE TABLE v3_load_submissions(
 ticket uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 outlet_id text NOT NULL REFERENCES v3_pilot_outlets,
 payment_ref text UNIQUE NOT NULL CHECK(payment_ref ~ '^[A-Z0-9_-]{6,48}$'),
 pesos integer NOT NULL CHECK(pesos BETWEEN 1 AND 100000),
 submitted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 approved boolean, reviewer text REFERENCES users(id), reviewed_at timestamptz
);
ALTER TABLE v3_load_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE v3_payment_keys ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON v3_load_submissions,v3_payment_keys FROM PUBLIC,hiroma_app_runtime,anon,authenticated,service_role;
CREATE FUNCTION v3_claim_payment() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 INSERT INTO v3_payment_keys VALUES(NEW.payment_ref);
 RETURN NEW;
END $$;
CREATE TRIGGER claim_payment AFTER INSERT ON v3_load_submissions FOR EACH ROW EXECUTE FUNCTION v3_claim_payment();
CREATE TRIGGER claim_payment AFTER INSERT ON v3_sale_submissions FOR EACH ROW EXECUTE FUNCTION v3_claim_payment();
CREATE FUNCTION v3_verify_load() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('v3funds:'||NEW.outlet_id,0));
 IF TG_OP='INSERT' THEN
  IF NEW.approved IS NOT NULL OR NEW.reviewer IS NOT NULL OR NEW.reviewed_at IS NOT NULL THEN RAISE EXCEPTION 'Pending only'; END IF;
  NEW.submitted_at:=clock_timestamp();
 ELSE
  IF OLD.approved IS NOT NULL OR NEW.approved IS NULL OR
    (to_jsonb(NEW)-'approved'-'reviewer')<>(to_jsonb(OLD)-'approved'-'reviewer')
    OR NEW.reviewer=NEW.outlet_id OR NOT EXISTS(SELECT FROM users WHERE id=NEW.reviewer AND role='admin' AND status='active' AND NOT login_disabled)
    THEN RAISE EXCEPTION 'Invalid load review'; END IF;
  NEW.reviewed_at:=clock_timestamp();
  IF NOT NEW.approved THEN RETURN NEW; END IF;
 END IF;
 IF NOT EXISTS(SELECT FROM v3_checkout_outlets WHERE id=NEW.outlet_id AND channel='city') THEN RAISE EXCEPTION 'City only'; END IF;
 IF TG_OP='UPDATE' THEN
  INSERT INTO v3_funding_ledger(account,owner_id,reference,actor_id,delta)
  VALUES('city_load',NEW.outlet_id,'credit:'||NEW.payment_ref,NEW.reviewer,NEW.pesos);
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER verify_load BEFORE INSERT OR UPDATE ON v3_load_submissions FOR EACH ROW EXECUTE FUNCTION v3_verify_load();
CREATE TRIGGER keep_load BEFORE DELETE ON v3_load_submissions FOR EACH ROW EXECUTE FUNCTION v3_lock_journal();

-- Only trigger entry points can mutate stock, funding or reward journals.
ALTER FUNCTION v3_check_submission() SECURITY DEFINER;
ALTER FUNCTION v3_verify_load() SECURITY DEFINER;
ALTER FUNCTION v3_claim_payment() SECURITY DEFINER;
REVOKE ALL ON FUNCTION v3_check_submission(),v3_verify_load(),v3_claim_payment(),v3_lock_journal(),
 v3_record_rewards(),v3_post_bottle_order(uuid,text,text,text,integer,numeric,text),v3_on_handover()
 FROM PUBLIC,anon,authenticated,service_role,hiroma_app_runtime;
REVOKE ALL ON v3_sale_submissions,v3_checkout_stock,v3_checkout_outlets,v3_load_submissions,v3_payment_keys
 FROM PUBLIC,anon,authenticated,service_role,hiroma_app_runtime;
GRANT SELECT ON v3_checkout_stock,v3_checkout_outlets TO hiroma_app_runtime;
CREATE POLICY read_sales ON v3_sale_submissions FOR SELECT TO hiroma_app_runtime USING(true);
CREATE POLICY submit_sales ON v3_sale_submissions FOR INSERT TO hiroma_app_runtime WITH CHECK(approved IS NULL);
CREATE POLICY review_sales ON v3_sale_submissions FOR UPDATE TO hiroma_app_runtime USING(approved IS NULL) WITH CHECK(approved IS NOT NULL);
GRANT SELECT, INSERT(proof_hash,payment_ref,method,outlet_id,buyer_id,product_id,units,price,channel),
 UPDATE(approved,reviewer) ON v3_sale_submissions TO hiroma_app_runtime;
CREATE POLICY read_deposits ON v3_load_submissions FOR SELECT TO hiroma_app_runtime USING(true);
CREATE POLICY submit_deposits ON v3_load_submissions FOR INSERT TO hiroma_app_runtime WITH CHECK(approved IS NULL);
CREATE POLICY review_deposits ON v3_load_submissions FOR UPDATE TO hiroma_app_runtime USING(approved IS NULL) WITH CHECK(approved IS NOT NULL);
GRANT SELECT, INSERT(outlet_id,payment_ref,pesos), UPDATE(approved,reviewer) ON v3_load_submissions TO hiroma_app_runtime;
-- Verified receipt summary for the owner review screen. No access to raw ledger writes.
CREATE VIEW public.v3_retail_receipts AS
 SELECT payment_ref,outlet_id,member_id,sponsor_id,units,affiliate,sponsor_override,nationwide_pool,load_debit,settled_at
 FROM public.v3_bottle_orders;
REVOKE ALL ON public.v3_retail_receipts FROM PUBLIC,anon,authenticated,service_role,hiroma_app_runtime;
GRANT SELECT ON public.v3_retail_receipts TO hiroma_app_runtime;
COMMIT;
