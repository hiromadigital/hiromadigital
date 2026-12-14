-- Local simulation only. Apply after 08. Never writes to production wallets.
BEGIN;
DO $$ BEGIN
 IF current_database()<>'hiroma_v3_stage' THEN RAISE EXCEPTION 'Local preview only'; END IF;
END $$;
LOCK TABLE v3_preview_receipts IN ACCESS EXCLUSIVE MODE;
ALTER TABLE v3_affiliate_events
 DROP CONSTRAINT v3_affiliate_events_unit_price_check,
 ADD CHECK(unit_price IN (249,219,199)),
 ADD COLUMN override_amount integer GENERATED ALWAYS AS
 (CASE WHEN unit_price=249 THEN 0 WHEN event_kind='sale' THEN 10*quantity ELSE -10*quantity END) STORED,
 ADD COLUMN pool_amount integer GENERATED ALWAYS AS
 (CASE WHEN unit_price=249 THEN 0 WHEN event_kind='sale' THEN 5*quantity ELSE -5*quantity END) STORED;
-- Operator-only attestations. A distributor's linked personal account is the sponsor.
CREATE TABLE v3_retail_checks(
 member_id text,request_id uuid,checked_by text DEFAULT session_user NOT NULL,
 checked_at timestamptz DEFAULT now() NOT NULL,PRIMARY KEY(member_id,request_id),
 FOREIGN KEY(member_id,request_id) REFERENCES v3_preview_orders(member_id,request_id)
);
CREATE TABLE v3_pool_clearance(
 period date CHECK(extract(day FROM period)=1),
 member_id text REFERENCES v3_memberships(user_id),
 kyc_approved boolean NOT NULL DEFAULT false,good_standing boolean NOT NULL DEFAULT false,
 reviewed_by text DEFAULT session_user NOT NULL, PRIMARY KEY(period,member_id)
);
CREATE TABLE v3_pool_closes(
 period date PRIMARY KEY CHECK(extract(day FROM period)=1),
 fund_centavos bigint NOT NULL CHECK(fund_centavos>=0),shares bigint NOT NULL CHECK(shares>=0),
 closed_at timestamptz NOT NULL DEFAULT now(),closed_by text NOT NULL DEFAULT session_user
);
CREATE TABLE v3_pool_awards(
 period date REFERENCES v3_pool_closes(period),member_id text REFERENCES v3_memberships(user_id),
 shares bigint NOT NULL CHECK(shares>=10),centavos bigint NOT NULL CHECK(centavos>=0),
 PRIMARY KEY(period,member_id)
);
CREATE TRIGGER v3_awards_locked BEFORE UPDATE OR DELETE ON v3_pool_awards FOR EACH ROW EXECUTE FUNCTION v3_reject_history_edit();
CREATE TRIGGER v3_close_locked BEFORE UPDATE OR DELETE ON v3_pool_closes FOR EACH ROW EXECUTE FUNCTION v3_reject_history_edit();
CREATE TRIGGER v3_retail_locked BEFORE UPDATE OR DELETE ON v3_retail_checks FOR EACH ROW EXECUTE FUNCTION v3_reject_history_edit();
CREATE OR REPLACE FUNCTION public.v3_settle_receipt() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,public AS $$
DECLARE
 o public.v3_preview_orders%ROWTYPE;
 m public.v3_memberships%ROWTYPE;
 r public.v3_referrals%ROWTYPE;
 sale public.v3_affiliate_events%ROWTYPE;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Use a reversal'; END IF;
 SELECT * INTO STRICT m FROM public.v3_memberships WHERE user_id=NEW.member_id FOR UPDATE;
 SELECT * INTO STRICT o FROM public.v3_preview_orders WHERE member_id=NEW.member_id AND request_id=NEW.request_id;
 SELECT * INTO STRICT r FROM public.v3_referrals WHERE user_id=NEW.member_id;
 IF EXISTS(SELECT FROM public.v3_pool_closes WHERE period=date_trunc('month',greatest(NEW.paid_at,NEW.completed_at) AT TIME ZONE 'Asia/Manila')::date) THEN
   RAISE EXCEPTION 'Pool period closed. Manual reconciliation required';
 END IF;
 IF TG_OP='UPDATE' THEN
   IF OLD.reversed_at IS NOT NULL OR NEW.reversed_at IS NULL OR NEW.reversed_at>clock_timestamp()
      OR (to_jsonb(NEW)-'reversed_at')<>(to_jsonb(OLD)-'reversed_at') THEN RAISE EXCEPTION 'Invalid reversal'; END IF;
   SELECT * INTO STRICT sale FROM public.v3_affiliate_events WHERE buyer_id=NEW.member_id AND request_id=NEW.request_id AND event_kind='sale';
   IF sale.unit_price=249 AND (m.verified_bottles>5 OR m.approved_tier IS NOT NULL)
     THEN RAISE EXCEPTION 'Review later loyalty purchases or approvals before refunding'; END IF;
   INSERT INTO public.v3_affiliate_events(buyer_id,request_id,sponsor_id,event_kind,quantity,unit_price,rate)
     VALUES(sale.buyer_id,sale.request_id,sale.sponsor_id,'reversal',sale.quantity,sale.unit_price,sale.rate);
   UPDATE public.v3_memberships SET verified_bottles=verified_bottles-sale.quantity WHERE user_id=m.user_id;
   RETURN NEW;
 END IF;
 IF NEW.reversed_at IS NOT NULL OR least(NEW.paid_at,NEW.completed_at)<o.created_at
  OR greatest(NEW.paid_at,NEW.completed_at)>clock_timestamp() OR o.created_at<r.verified_at
  OR m.approved_tier='dealer' OR o.payment_method IS NULL OR o.product_id IS NULL
  OR NOT EXISTS(SELECT FROM public.products WHERE id=o.product_id AND type='physical')
  THEN RAISE EXCEPTION 'Invalid verified sale'; END IF;
 IF o.unit_price=199 AND NOT EXISTS(SELECT FROM public.v3_retail_checks WHERE member_id=o.member_id AND request_id=o.request_id)
 THEN RAISE EXCEPTION 'Verify genuine reseller retail purchase before settlement'; END IF;
 IF o.payment_method IN ('gcash','bank_transfer') AND NOT EXISTS(
   SELECT FROM public.v3_preview_proofs p WHERE p.member_id=o.member_id AND p.request_id=o.request_id
   AND p.paid_at<=NEW.paid_at AND p.submitted_at<=NEW.completed_at)
   THEN RAISE EXCEPTION 'Payment proof required'; END IF;
 IF (m.verified_bottles<5 AND (o.unit_price<>249 OR m.verified_bottles+o.quantity>5))
    OR (m.verified_bottles>=5 AND o.unit_price<>CASE WHEN m.approved_tier='reseller' THEN 199 ELSE 219 END)
    THEN RAISE EXCEPTION 'Refresh loyalty pricing before accepting this sale'; END IF;
 INSERT INTO public.v3_affiliate_events(buyer_id,request_id,sponsor_id,event_kind,quantity,unit_price,rate)
 VALUES(o.member_id,o.request_id,r.sponsor_id,'sale',o.quantity,o.unit_price,CASE WHEN m.verified_bottles<5 THEN 50 ELSE 0 END);
 UPDATE public.v3_memberships SET verified_bottles=verified_bottles+o.quantity WHERE user_id=m.user_id;
 RETURN NEW;
END $$;

CREATE VIEW v3_monthly_performance AS
WITH repeat_sales AS (
 SELECT date_trunc('month',greatest(c.paid_at,c.completed_at) AT TIME ZONE 'Asia/Manila')::date AS period,
 e.sponsor_id,e.buyer_id,e.quantity,e.pool_amount,
 (buyer.status='active' AND NOT buyer.login_disabled AND buyer.role='reseller'
   AND b.verified_bottles>=5 AND b.approved_tier IS DISTINCT FROM 'dealer') AS eligible
 FROM v3_affiliate_events e JOIN v3_preview_receipts c ON c.member_id=e.buyer_id AND c.request_id=e.request_id
 JOIN users buyer ON buyer.id=e.buyer_id JOIN v3_memberships b ON b.user_id=e.buyer_id
 WHERE e.event_kind='sale' AND e.pool_amount>0 AND c.reversed_at IS NULL
), volumes AS (
 SELECT period,sponsor_id,sum(pool_amount)::bigint funded,
 count(DISTINCT buyer_id) FILTER(WHERE eligible) active_directs,
 coalesce(sum(quantity) FILTER(WHERE eligible),0) bottles
 FROM repeat_sales GROUP BY period,sponsor_id
), qualified AS (
 SELECT v.*,CASE WHEN v.active_directs>=5 AND v.bottles>=10
   AND m.approved_tier IN ('reseller','dealer') AND m.approved_at<((v.period+interval '1 month') AT TIME ZONE 'Asia/Manila')
   AND sponsor.role='reseller' AND sponsor.status='active' AND NOT sponsor.login_disabled
   AND a.kyc_approved AND a.good_standing THEN v.bottles ELSE 0 END AS shares
 FROM volumes v LEFT JOIN v3_memberships m ON m.user_id=v.sponsor_id
 JOIN users sponsor ON sponsor.id=v.sponsor_id
 LEFT JOIN v3_pool_clearance a ON a.member_id=v.sponsor_id AND a.period=v.period
), totals AS (
 SELECT q.*,sum(funded*100) OVER w AS fund_centavos,sum(shares) OVER w AS total_shares
 FROM qualified q WINDOW w AS (PARTITION BY period)
), split AS (
 SELECT t.*,coalesce(div(fund_centavos*shares,nullif(total_shares,0)),0) base,
 row_number() OVER(PARTITION BY period ORDER BY mod(fund_centavos*shares,nullif(total_shares,0)) DESC,sponsor_id) priority
 FROM totals t
)
SELECT split.*, (base+CASE WHEN shares>0 AND priority<=fund_centavos-sum(base) OVER(PARTITION BY period) THEN 1 ELSE 0 END)::bigint AS estimated_centavos
FROM split;

-- Operator closes only after 7 full Manila days. Unqualified funds stay held.
CREATE FUNCTION v3_close_month(p date) RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
 IF current_database()<>'hiroma_v3_stage' OR p IS NULL OR extract(day FROM p)<>1 OR
   p+interval '1 month 7 days' > now() AT TIME ZONE 'Asia/Manila' THEN RAISE EXCEPTION 'Month not ready'; END IF;
 LOCK TABLE v3_preview_receipts,v3_pool_clearance,v3_memberships,users IN SHARE ROW EXCLUSIVE MODE;
 IF EXISTS(SELECT FROM v3_pool_closes WHERE period=p) THEN RETURN; END IF;
 INSERT INTO v3_pool_closes(period,fund_centavos,shares)
 SELECT p,coalesce(max(fund_centavos),0),coalesce(max(total_shares),0) FROM v3_monthly_performance WHERE period=p;
 INSERT INTO v3_pool_awards(period,member_id,shares,centavos)
 SELECT p,sponsor_id,shares,estimated_centavos FROM v3_monthly_performance WHERE period=p AND shares>0;
 IF EXISTS(SELECT FROM v3_pool_closes WHERE period=p AND shares>0 AND fund_centavos<>
   (SELECT coalesce(sum(centavos),0) FROM v3_pool_awards WHERE period=p)) THEN RAISE EXCEPTION 'Pool mismatch'; END IF;
END $$;
REVOKE ALL ON FUNCTION v3_close_month(date) FROM PUBLIC;
REVOKE ALL ON v3_pool_clearance,v3_retail_checks,v3_pool_awards,v3_pool_closes,v3_monthly_performance FROM PUBLIC;
DO $$ DECLARE role_name text; BEGIN
 FOR role_name IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role','hiroma_app_runtime') LOOP
   EXECUTE format('REVOKE ALL ON v3_pool_clearance,v3_retail_checks,v3_pool_awards,v3_pool_closes,v3_monthly_performance FROM %I',role_name);
   EXECUTE format('REVOKE ALL ON FUNCTION v3_close_month(date) FROM %I',role_name);
 END LOOP;
 IF EXISTS(SELECT FROM pg_roles WHERE rolname='hiroma_app_runtime') THEN
 GRANT SELECT ON v3_monthly_performance,v3_pool_awards TO hiroma_app_runtime;
 END IF;
END $$;
COMMIT;
