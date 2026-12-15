-- PostgreSQL 17+ local rehearsal only. Cut over at event insertion, never by buyer signup date.
BEGIN;
DO $$ BEGIN
 IF current_database()<>'hiroma_v3_stage' OR to_regclass('public.v3_city_entries') IS NULL
 THEN RAISE EXCEPTION 'Requires local stage through 15'; END IF;
END $$;
LOCK TABLE public.v3_preview_receipts, public.v3_pos_sales, public.v3_affiliate_events IN ACCESS EXCLUSIVE MODE;

CREATE FUNCTION public.v3_tag_repeat_policy() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,public AS $$
BEGIN
 IF NEW.event_kind='reversal' THEN
  SELECT rule_version INTO STRICT NEW.rule_version FROM public.v3_affiliate_events
   WHERE buyer_id=NEW.buyer_id AND request_id=NEW.request_id AND event_kind='sale';
 ELSE
  NEW.rule_version:=CASE WHEN NEW.unit_price=249 THEN 'v3-first-five-1' ELSE 'v3-repeat-10-10' END;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER v3_tag_repeat BEFORE INSERT ON public.v3_affiliate_events
 FOR EACH ROW EXECUTE FUNCTION public.v3_tag_repeat_policy();

ALTER TABLE public.v3_affiliate_events ALTER COLUMN pool_amount SET EXPRESSION AS (
 CASE WHEN unit_price=249 THEN 0 ELSE
  (CASE WHEN event_kind='sale' THEN quantity ELSE -quantity END) *
  (CASE WHEN rule_version='v3-repeat-10-10' THEN 10 ELSE 5 END)
 END
);

-- Keep the City debit at 20 and require the entire debit to reconcile to rewards.
CREATE OR REPLACE FUNCTION v3_city_post() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE city text; movement integer; after_balance bigint; sale_id uuid; topup uuid; action text;
BEGIN
 IF TG_TABLE_NAME='v3_city_reviews' THEN
  IF NOT NEW.approved THEN RETURN NEW; END IF;
  SELECT owner_id,pesos,id INTO STRICT city,movement,topup FROM v3_city_load_requests WHERE id=NEW.id;
  action:='load';
 ELSIF TG_TABLE_NAME='v3_pos_sales' THEN
  SELECT CASE o.outlet WHEN 'Tacloban City Distributor' THEN 'preview_tacloban' WHEN 'Sogod Branch' THEN 'preview_sogod' END,
   (199-o.unit_price)*o.quantity
   INTO STRICT city,movement FROM v3_preview_orders o JOIN v3_affiliate_events e
   ON e.buyer_id=o.member_id AND e.request_id=o.request_id AND e.event_kind='sale'
   AND e.quantity=o.quantity AND e.unit_price=o.unit_price AND e.sponsor_id<>o.member_id
   JOIN v3_preview_receipts p ON p.member_id=o.member_id AND p.request_id=o.request_id
   WHERE o.request_id=NEW.request_id AND o.member_id=NEW.member_id AND p.reversed_at IS NULL
   AND o.unit_price IN (219,249) AND e.amount+e.override_amount+e.pool_amount=CASE o.unit_price WHEN 249 THEN 50 ELSE 20 END*o.quantity;
  IF city IS DISTINCT FROM NEW.owner_id THEN RAISE EXCEPTION 'Wrong outlet'; END IF;
  IF city='preview_sogod' THEN RETURN NEW; END IF;
  sale_id:=NEW.request_id; action:='sale';
 ELSE
  SELECT j.owner_id,-j.delta,j.receipt INTO city,movement,sale_id FROM v3_city_entries j
   JOIN v3_pos_sales s ON s.request_id=j.receipt WHERE j.receipt=NEW.request_id AND s.member_id=NEW.member_id AND j.kind='sale';
  IF NOT FOUND THEN RETURN NEW; END IF;
  action:='return';
 END IF;
 UPDATE v3_city_balance SET pesos=pesos+movement WHERE owner_id=city AND pesos+movement>=0 RETURNING pesos INTO after_balance;
 IF NOT FOUND THEN RAISE EXCEPTION 'V3_INSUFFICIENT_LOAD'; END IF;
 INSERT INTO v3_city_entries(owner_id,load_id,receipt,kind,delta,balance)
 VALUES(city,topup,sale_id,action,movement,after_balance);
 RETURN NEW;
END $$;
COMMIT;
