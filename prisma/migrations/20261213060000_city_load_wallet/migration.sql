BEGIN;
CREATE TABLE public.city_load_requests (
 id uuid PRIMARY KEY,
 city_id text NOT NULL REFERENCES public.users(id),
 amount integer NOT NULL CHECK(amount BETWEEN 50 AND 1000000 AND amount%50=0),
 reference text NOT NULL CHECK(reference ~ '^[A-Z0-9]{6,64}$'),
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 reviewed_by text REFERENCES public.users(id), reviewed_at timestamptz,
 CHECK ((status='pending')=(reviewed_by IS NULL AND reviewed_at IS NULL))
);
CREATE UNIQUE INDEX city_load_reference ON public.city_load_requests(reference) WHERE status<>'rejected';
CREATE INDEX city_load_requests_owner ON public.city_load_requests(city_id,created_at DESC);
CREATE TABLE public.city_load_balances (
 city_id text PRIMARY KEY REFERENCES public.users(id),
 balance bigint NOT NULL DEFAULT 0 CHECK(balance>=0)
);
CREATE TABLE public.city_load_entries (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 city_id text NOT NULL REFERENCES public.users(id),
 actor_id text NOT NULL REFERENCES public.users(id),
 request_id uuid UNIQUE REFERENCES public.city_load_requests(id),
 order_id text UNIQUE REFERENCES public.activation_purchases(order_id) DEFERRABLE INITIALLY DEFERRED,
 proof_id text UNIQUE,
 member_id text REFERENCES public.users(id),
 delta integer NOT NULL,
 balance_after bigint NOT NULL CHECK(balance_after>=0),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK ((delta>0 AND request_id IS NOT NULL AND order_id IS NULL AND member_id IS NULL AND proof_id IS NULL)
 OR (delta<0 AND request_id IS NULL AND order_id IS NOT NULL AND member_id IS NOT NULL AND proof_id IS NOT NULL))
);
CREATE INDEX city_load_entries_owner ON public.city_load_entries(city_id,id DESC);

CREATE FUNCTION public.request_city_load(city text, ticket uuid, pesos integer, ref text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM public.users u JOIN public.distributor_profiles d ON d.user_id=u.id
    WHERE u.id=city AND u.role='city' AND u.status='active' AND d.is_active AND d.dist_level='city') THEN
   RAISE EXCEPTION 'Invalid City account';
 END IF;
 INSERT INTO public.city_load_requests(id,city_id,amount,reference) VALUES(ticket,city,pesos,ref)
 ON CONFLICT DO NOTHING;
 IF NOT FOUND AND NOT EXISTS (SELECT 1 FROM public.city_load_requests WHERE id=ticket AND city_id=city AND amount=pesos AND reference=ref) THEN
   RETURN 'duplicate';
 END IF;
 RETURN 'recorded';
END $$;

CREATE FUNCTION public.review_city_load(actor text,ticket uuid,decision text,pesos integer,ref text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE r public.city_load_requests%ROWTYPE; remaining bigint;
BEGIN
 IF decision IS NULL OR decision NOT IN ('approved','rejected') OR NOT EXISTS (
   SELECT 1 FROM public.users WHERE id=actor AND role='admin' AND status='active' AND NOT login_disabled AND NOT admin_access_managed
 ) THEN RAISE EXCEPTION 'Invalid load review'; END IF;
 SELECT * INTO r FROM public.city_load_requests WHERE id=ticket FOR UPDATE;
 IF NOT FOUND OR r.amount IS DISTINCT FROM pesos OR r.reference IS DISTINCT FROM ref THEN RETURN 'mismatch'; END IF;
 IF r.status<>'pending' THEN RETURN 'reviewed'; END IF;
 IF decision='approved' THEN
   IF NOT EXISTS (SELECT 1 FROM public.users u JOIN public.distributor_profiles d ON d.user_id=u.id
     WHERE u.id=r.city_id AND u.status='active' AND u.role='city' AND d.dist_level='city' AND d.is_active)
     THEN RETURN 'inactive'; END IF;
   INSERT INTO public.city_load_balances(city_id,balance) VALUES(r.city_id,r.amount)
   ON CONFLICT(city_id) DO UPDATE SET balance=city_load_balances.balance+excluded.balance RETURNING balance INTO remaining;
   INSERT INTO public.city_load_entries(city_id,actor_id,request_id,delta,balance_after)
     VALUES(r.city_id,actor,ticket,r.amount,remaining);
 END IF;
 UPDATE public.city_load_requests SET status=decision,reviewed_by=actor,reviewed_at=clock_timestamp() WHERE id=ticket;
 RETURN decision;
END $$;

CREATE FUNCTION public.spend_city_load(city text,actor text,buyer text,sale text,proof_hash text,units integer)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE m public.member_activation%ROWTYPE; proof text; remaining bigint;
BEGIN
 SELECT * INTO m FROM public.member_activation WHERE user_id=buyer FOR UPDATE;
 IF NOT FOUND OR m.activated_at IS NOT NULL OR units IS NULL OR units NOT BETWEEN 1 AND m.goal-m.bottles THEN RETURN 'changed'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.users u JOIN public.distributor_profiles d ON d.user_id=u.id
    WHERE u.id=city AND u.status='active' AND u.role='city' AND d.dist_level='city' AND d.is_active)
 OR NOT EXISTS(SELECT 1 FROM public.users WHERE id=buyer AND status='active' AND role='reseller')
 OR (actor<>city AND NOT EXISTS(SELECT 1 FROM public.staff_profiles s JOIN public.users u ON u.id=s.user_id
    WHERE s.owner_id=city AND s.user_id=actor AND s.is_active AND u.status='active')) THEN RETURN 'invalid'; END IF;
 SELECT id INTO proof FROM public.walk_in_member_scan_proofs WHERE token_hash=proof_hash AND distributor_id=city
    AND reseller_id=buyer AND used_at IS NOT NULL AND expires_at>clock_timestamp() FOR UPDATE;
 IF NOT FOUND THEN RETURN 'invalid'; END IF;
 UPDATE public.city_load_balances SET balance=balance-50*units WHERE city_id=city AND balance>=50*units RETURNING balance INTO remaining;
 IF NOT FOUND THEN RETURN 'insufficient'; END IF;
 INSERT INTO public.city_load_entries(city_id,actor_id,order_id,member_id,proof_id,delta,balance_after)
 VALUES(city,actor,sale,buyer,proof,-50*units,remaining);
 RETURN 'charged';
END $$;
-- A paid activation sale cannot be voided independently of its stamp and load.
CREATE FUNCTION public.protect_city_load_order() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF EXISTS (SELECT 1 FROM public.city_load_entries WHERE order_id=OLD.id)
 AND (NEW.status,NEW.payment_status,NEW.buyer_id,NEW.seller_id,NEW.total_amount)
   IS DISTINCT FROM (OLD.status,OLD.payment_status,OLD.buyer_id,OLD.seller_id,OLD.total_amount) THEN
   RAISE EXCEPTION 'City load reversal requires a linked adjustment' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.protect_city_load_order() FROM PUBLIC;
CREATE TRIGGER protect_city_load_order BEFORE UPDATE OF status,payment_status,buyer_id,seller_id,total_amount
ON public.orders FOR EACH ROW EXECUTE FUNCTION public.protect_city_load_order();

CREATE FUNCTION public.check_city_load_sale() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF NEW.order_id IS NOT NULL AND NOT EXISTS(
   SELECT 1 FROM public.activation_purchases a JOIN public.orders o ON o.id=a.order_id
   WHERE a.order_id=NEW.order_id AND a.user_id=NEW.member_id AND a.bottles*50=-NEW.delta
   AND o.seller_id=NEW.city_id AND o.buyer_id=a.user_id AND o.payment_status='paid' AND o.status='delivered'
   AND o.order_type='offline' AND o.total_amount=a.bottles*249 AND NOT o.is_non_member_sale
   AND (SELECT sum(i.quantity) FROM public.order_items i WHERE i.order_id=o.id)=a.bottles
 ) THEN RAISE EXCEPTION 'City load requires a matching verified purchase'; END IF;
 RETURN NEW;
END $$;
CREATE CONSTRAINT TRIGGER city_load_complete AFTER INSERT ON public.city_load_entries
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.check_city_load_sale();

-- Keep company outlets unchanged. Only a prepaid checkout can use the City path.
DO $$ DECLARE d text; marker text:='(d.dist_level=''branch'' AND d.is_active)';
BEGIN
 SELECT pg_get_functiondef('public.check_activation_item()'::regprocedure) INTO d;
 IF position(marker in d)=0 THEN RAISE EXCEPTION 'Unexpected activation policy'; END IF;
 EXECUTE replace(d,marker,marker||$replacement$ OR
   (u.role='city' AND u.status='active' AND d.is_active AND d.dist_level='city'
    AND EXISTS (SELECT 1 FROM public.city_load_entries e WHERE e.city_id=seller
      AND e.member_id=m.user_id AND e.order_id=NEW.order_id)
    AND EXISTS (SELECT 1 FROM public.products p WHERE p.id=NEW.product_id AND p.city_price=179 AND p.reseller_price=199))
 $replacement$);
END $$;

REVOKE ALL ON public.city_load_entries, public.city_load_balances, public.city_load_requests FROM PUBLIC;
REVOKE ALL ON FUNCTION public.request_city_load(text,uuid,integer,text),
 public.review_city_load(text,uuid,text,integer,text),public.spend_city_load(text,text,text,text,text,integer),
 public.check_city_load_sale() FROM PUBLIC;
CREATE FUNCTION public.configure_city_load_runtime(runtime_name text) RETURNS void
LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 EXECUTE format('REVOKE ALL ON public.city_load_entries,public.city_load_balances,public.city_load_requests FROM %I',runtime_name);
 EXECUTE format('GRANT SELECT ON public.city_load_entries,public.city_load_balances,public.city_load_requests TO %I',runtime_name);
 EXECUTE format('GRANT EXECUTE ON FUNCTION public.request_city_load(text,uuid,integer,text), public.review_city_load(text,uuid,text,integer,text), public.spend_city_load(text,text,text,text,text,integer) TO %I',runtime_name);
END $$;
REVOKE ALL ON FUNCTION public.configure_city_load_runtime(text) FROM PUBLIC;
DO $$ DECLARE r text; d text; marker text:='EXECUTE format(''REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM %I'',runtime_name);';
BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated','hiroma_app_runtime'] LOOP
   IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN
     EXECUTE format('REVOKE ALL ON public.city_load_entries,public.city_load_balances,public.city_load_requests FROM %I',r);
     EXECUTE format('REVOKE ALL ON FUNCTION public.request_city_load(text,uuid,integer,text),public.review_city_load(text,uuid,text,integer,text),public.spend_city_load(text,text,text,text,text,integer),public.check_city_load_sale(),public.configure_city_load_runtime(text) FROM %I',r);
     IF r='hiroma_app_runtime' THEN PERFORM public.configure_city_load_runtime(r); END IF;
   END IF;
 END LOOP;
 SELECT pg_get_functiondef('public.configure_financial_runtime_role(text)'::regprocedure) INTO d;
 IF position(marker in d)=0 THEN RAISE EXCEPTION 'Unexpected role policy'; END IF;
 EXECUTE replace(d,marker,marker||' PERFORM public.configure_city_load_runtime(runtime_name);');
END $$;
COMMIT;
