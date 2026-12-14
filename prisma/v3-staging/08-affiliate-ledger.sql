-- Stage only. Run after 07-checkout-evidence.sql. No public settlement RPC.
BEGIN;
DO $$ BEGIN
 IF current_database() <> 'hiroma_v3_stage' THEN RAISE EXCEPTION 'Local preview only'; END IF;
END $$;
LOCK TABLE public.v3_preview_receipts IN ACCESS EXCLUSIVE MODE;
CREATE TABLE public.v3_affiliate_events (
 buyer_id text NOT NULL,
 request_id uuid NOT NULL,
 sponsor_id text NOT NULL REFERENCES public.users(id),
 event_kind text NOT NULL CHECK(event_kind IN ('sale','reversal')),
 quantity integer NOT NULL CHECK(quantity>0),
 unit_price integer NOT NULL CHECK(unit_price IN (249,219)),
 rate integer NOT NULL CHECK(rate=CASE WHEN unit_price=249 THEN 50 ELSE 0 END),
 amount integer GENERATED ALWAYS AS (quantity*rate*CASE WHEN event_kind='sale' THEN 1 ELSE -1 END) STORED,
 rule_version text NOT NULL DEFAULT 'v3-first-five-1',
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 recorded_by text NOT NULL DEFAULT session_user,
 PRIMARY KEY(buyer_id,request_id,event_kind),
 FOREIGN KEY(buyer_id,request_id) REFERENCES public.v3_preview_receipts(member_id,request_id),
 CHECK(buyer_id<>sponsor_id)
);
CREATE INDEX v3_affiliate_history_idx ON public.v3_affiliate_events(sponsor_id,recorded_at);
ALTER TABLE public.v3_affiliate_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.v3_affiliate_events FROM PUBLIC;
DO $$ BEGIN
 IF EXISTS(SELECT FROM pg_roles WHERE rolname='hiroma_app_runtime') THEN
 REVOKE ALL ON public.v3_affiliate_events FROM hiroma_app_runtime;
 GRANT SELECT ON public.v3_affiliate_events TO hiroma_app_runtime;
 CREATE POLICY affiliate_read ON public.v3_affiliate_events FOR SELECT TO hiroma_app_runtime USING (true);
 END IF;
END $$;

-- Preserve the earlier fictional demo receipts only if the starting state is unambiguous.
DO $$ BEGIN
 IF EXISTS(SELECT FROM v3_preview_receipts c JOIN v3_preview_orders o USING(member_id,request_id)
   JOIN v3_memberships m ON m.user_id=c.member_id
   JOIN v3_referrals r ON r.user_id=c.member_id
   WHERE m.verified_bottles<>0 OR o.unit_price<>249 OR o.created_at<r.verified_at
   OR least(c.paid_at,c.completed_at)<o.created_at OR greatest(c.paid_at,c.completed_at)>now())
 OR EXISTS(SELECT FROM v3_preview_receipts c JOIN v3_preview_orders o USING(member_id,request_id)
   GROUP BY member_id HAVING sum(quantity)>5)
 THEN RAISE EXCEPTION 'Reconcile staging receipts before applying'; END IF;
END $$;
INSERT INTO v3_affiliate_events(buyer_id,request_id,sponsor_id,event_kind,quantity,unit_price,rate)
SELECT c.member_id,c.request_id,r.sponsor_id,k.kind,o.quantity,o.unit_price,50
FROM v3_preview_receipts c JOIN v3_preview_orders o USING(member_id,request_id)
JOIN v3_referrals r ON c.member_id=r.user_id CROSS JOIN (VALUES ('sale'),('reversal')) k(kind)
WHERE k.kind='sale' OR c.reversed_at IS NOT NULL;
UPDATE v3_memberships m SET verified_bottles=x.qty FROM
 (SELECT buyer_id,sum(CASE WHEN event_kind='sale' THEN quantity ELSE -quantity END) qty
 FROM v3_affiliate_events GROUP BY buyer_id) x WHERE m.user_id=x.buyer_id;

CREATE FUNCTION public.v3_reject_history_edit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'V3 history is immutable'; END $$;
CREATE TRIGGER v3_events_immutable BEFORE UPDATE OR DELETE ON v3_affiliate_events
 FOR EACH ROW EXECUTE FUNCTION v3_reject_history_edit();
CREATE TRIGGER v3_sponsor_immutable BEFORE UPDATE OR DELETE ON v3_referrals
 FOR EACH ROW EXECUTE FUNCTION v3_reject_history_edit();
CREATE TRIGGER v3_order_immutable BEFORE UPDATE OR DELETE ON v3_preview_orders
 FOR EACH ROW EXECUTE FUNCTION v3_reject_history_edit();

CREATE FUNCTION public.v3_settle_receipt() RETURNS trigger LANGUAGE plpgsql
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
  OR m.approved_tier IS NOT NULL OR o.payment_method IS NULL OR o.product_id IS NULL
  OR NOT EXISTS(SELECT FROM public.products WHERE id=o.product_id AND type='physical')
  THEN RAISE EXCEPTION 'Invalid verified sale'; END IF;
 IF o.payment_method IN ('gcash','bank_transfer') AND NOT EXISTS(
   SELECT FROM public.v3_preview_proofs p WHERE p.member_id=o.member_id AND p.request_id=o.request_id
   AND p.paid_at<=NEW.paid_at AND p.submitted_at<=NEW.completed_at)
   THEN RAISE EXCEPTION 'Payment proof required'; END IF;
 IF (m.verified_bottles<5 AND (o.unit_price<>249 OR m.verified_bottles+o.quantity>5))
    OR (m.verified_bottles>=5 AND o.unit_price<>219)
    THEN RAISE EXCEPTION 'Refresh loyalty pricing before accepting this sale'; END IF;
 INSERT INTO public.v3_affiliate_events(buyer_id,request_id,sponsor_id,event_kind,quantity,unit_price,rate)
 VALUES(o.member_id,o.request_id,r.sponsor_id,'sale',o.quantity,o.unit_price,CASE WHEN m.verified_bottles<5 THEN 50 ELSE 0 END);
 UPDATE public.v3_memberships SET verified_bottles=verified_bottles+o.quantity WHERE user_id=m.user_id;
 RETURN NEW;
END $$;
CREATE TRIGGER v3_receipt_settlement AFTER INSERT OR UPDATE OR DELETE ON public.v3_preview_receipts
 FOR EACH ROW EXECUTE FUNCTION public.v3_settle_receipt();
COMMIT;
