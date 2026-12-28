BEGIN;
SET LOCAL lock_timeout='4s';
SET LOCAL search_path=pg_catalog,public;
CREATE TABLE public.starter_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 buyer text NOT NULL REFERENCES public.v3_memberships(user_id),
 outlet text NOT NULL REFERENCES public.users(id),
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','preparing','ready','completed','cancelled')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 accepted_at timestamptz, ready_at timestamptz, completed_at timestamptz,
 cancelled_by text REFERENCES public.users(id), cancelled_at timestamptz,
 mix jsonb NOT NULL DEFAULT '{}', cash numeric(12,2),tester boolean NOT NULL DEFAULT false,
 pickup_hash text UNIQUE, receipt text UNIQUE,
 CHECK ((state='completed')=(tester AND cash>=1990 AND completed_at IS NOT NULL))
);
CREATE UNIQUE INDEX starter_open ON public.starter_requests(buyer) WHERE state IN ('pending','preparing','ready');
CREATE UNIQUE INDEX starter_once ON public.starter_requests(buyer) WHERE state='completed';
CREATE TABLE public.starter_scans(
 proof text PRIMARY KEY,request_id uuid NOT NULL REFERENCES public.starter_requests(id)
);
CREATE TABLE public.starter_lines(
 ticket uuid PRIMARY KEY DEFAULT gen_random_uuid(),request_id uuid NOT NULL REFERENCES public.starter_requests(id),
 sku text NOT NULL,units integer NOT NULL CHECK(units BETWEEN 1 AND 10),UNIQUE(request_id,sku)
);
ALTER TABLE public.starter_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.starter_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.starter_scans ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.starter_requests,public.starter_lines,public.starter_scans FROM PUBLIC,anon,authenticated,hiroma_app_runtime;
CREATE POLICY starter_read ON public.starter_requests FOR SELECT TO hiroma_app_runtime USING(true);
CREATE POLICY starter_scan ON public.starter_scans FOR INSERT TO hiroma_app_runtime WITH CHECK(true);
GRANT SELECT ON public.starter_requests TO hiroma_app_runtime;
GRANT INSERT ON public.starter_scans TO hiroma_app_runtime;

-- Only server-created tickets for a single 10-unit starter bundle use the bundle quantity.
-- A mixed starter is one QR pickup, with one inventory and reward entry per scent.
DO $migration$
DECLARE src text; patched text;
BEGIN
 SELECT pg_get_functiondef('public.v3_check_submission()'::regprocedure) INTO src;
 patched:=replace(src,'NEW.units>=(SELECT minimum FROM public.v3_reseller_settings FOR SHARE)',
   '(NEW.units>=(SELECT minimum FROM public.v3_reseller_settings FOR SHARE) OR starter_proof IS NOT NULL)');
 IF src=patched THEN RAISE EXCEPTION 'Unexpected checkout version'; END IF;
 patched:=replace(patched,'DECLARE outlet v3_checkout_outlets%ROWTYPE;', 'DECLARE starter_proof text; outlet v3_checkout_outlets%ROWTYPE;');
 patched:=replace(patched,'IF TG_OP=''UPDATE'' THEN', $q$
 SELECT r.pickup_hash INTO starter_proof FROM public.starter_lines l JOIN public.starter_requests r ON r.id=l.request_id
 WHERE l.ticket=NEW.ticket AND r.state='ready' AND r.buyer=NEW.buyer_id AND r.outlet=NEW.outlet_id
 AND l.sku=NEW.product_id AND l.units=NEW.units AND NEW.method='cash' AND NEW.channel='branch' AND NEW.price=199;
 IF TG_OP='UPDATE' THEN$q$);
 patched:=replace(patched,'token_hash=NEW.proof_hash','token_hash=coalesce(starter_proof,NEW.proof_hash)');
 patched:=replace(patched,'NEW.approved AND NEW.price=199','NEW.approved AND NEW.price=199 AND starter_proof IS NULL');
 IF position('INTO starter_proof' in patched)=0 OR position('coalesce(starter_proof' in patched)=0 OR position('AND starter_proof IS NULL' in patched)=0 THEN RAISE EXCEPTION 'Checkout guard changed'; END IF;
 EXECUTE patched;
 SELECT pg_get_functiondef('public.v3_post_bottle_order(uuid,text,text,text,integer,numeric,text)'::regprocedure) INTO src;
 patched:=replace(src,'qty>=(SELECT minimum FROM public.v3_reseller_settings FOR SHARE)',
  '(qty>=(SELECT minimum FROM public.v3_reseller_settings FOR SHARE) OR starter)');
 IF src=patched THEN RAISE EXCEPTION 'Unexpected pricing version'; END IF;
 patched:=replace(patched,'old_order v3_bottle_orders%ROWTYPE;', 'starter boolean; old_order v3_bottle_orders%ROWTYPE;');
 patched:=replace(patched,'IF m.approved_tier IS NULL AND m.verified_bottles<5 THEN',$q$
 SELECT EXISTS(SELECT FROM public.starter_lines sl JOIN public.starter_requests sr ON sr.id=sl.request_id
   WHERE sl.ticket=v3_post_bottle_order.ticket AND sr.state='ready' AND sr.pickup_hash IS NOT NULL
   AND sr.buyer=v3_post_bottle_order.buyer AND sr.outlet=v3_post_bottle_order.outlet
   AND sl.sku=v3_post_bottle_order.sku AND sl.units=qty) INTO starter;
 IF m.approved_tier IS NULL AND m.verified_bottles<5 THEN$q$);
 patched:=replace(patched,'h.retail_checked AND h.paid_at','(h.retail_checked OR starter) AND h.paid_at');
 IF position('INTO starter;' in patched)=0 OR position('OR starter) AND h.paid_at' in patched)=0 THEN RAISE EXCEPTION 'Evidence guard changed'; END IF;
 EXECUTE patched;
END $migration$;

CREATE FUNCTION public.starter_transition(actor text,action text,rid uuid,items jsonb,proof text,tender numeric)
RETURNS public.starter_requests LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE r starter_requests; site text; line record; t uuid; seq integer:=0; ref text;
BEGIN
 SELECT h.outlet INTO STRICT site FROM hq_site h JOIN v3_checkout_outlets o ON o.id=h.outlet WHERE o.channel='branch';
 IF action='request' THEN
   PERFORM 1 FROM v3_memberships m JOIN users u ON u.id=m.user_id JOIN v3_referrals f ON f.user_id=m.user_id
    WHERE m.user_id=actor AND m.approved_tier IS NULL AND left(actor,3)='v3_' AND u.role='reseller'
    AND u.status='active' AND NOT u.login_disabled FOR UPDATE OF u,m;
   IF NOT FOUND THEN RAISE EXCEPTION 'Not eligible'; END IF;
   INSERT INTO starter_requests(buyer,outlet) VALUES(actor,site) RETURNING * INTO r;
   RETURN r;
 END IF;
 SELECT * INTO STRICT r FROM starter_requests WHERE id=rid AND outlet=site AND state IN ('pending','preparing','ready') FOR UPDATE;
 IF actor IS DISTINCT FROM site AND NOT (action='cancel' AND actor=r.buyer AND r.state='pending') THEN RAISE EXCEPTION 'Wrong outlet'; END IF;
 IF action='accept' AND r.state='pending' THEN
   UPDATE starter_requests SET state='preparing',accepted_at=clock_timestamp() WHERE id=rid RETURNING * INTO r;
 ELSIF action='ready' AND r.state='preparing' THEN
   IF items IS NULL OR jsonb_typeof(items)<>'object' OR EXISTS (SELECT FROM jsonb_each_text(items) WHERE value IS NULL OR value !~ '^([1-9]|10)$')
    OR (SELECT sum(value::int) FROM jsonb_each_text(items)) IS DISTINCT FROM 10 THEN RAISE EXCEPTION 'Select ten bottles'; END IF;
   FOR line IN SELECT key,value::int n FROM jsonb_each_text(items) ORDER BY key LOOP
     UPDATE inventory SET reserved_quantity=reserved_quantity+line.n,updated_at=clock_timestamp()
     WHERE owner_id=site AND product_id=line.key AND quantity-reserved_quantity>=line.n
       AND EXISTS (SELECT FROM v3_checkout_stock WHERE owner_id=site AND id=line.key);
     IF NOT FOUND THEN RAISE EXCEPTION 'Stock unavailable'; END IF;
   END LOOP;
   UPDATE starter_requests SET state='ready',mix=items,ready_at=clock_timestamp() WHERE id=rid RETURNING * INTO r;
 ELSIF action IN ('cancel','complete') THEN
   IF action='complete' THEN
     IF r.state<>'ready' OR tender IS NULL OR tender<1990 OR tender>999999999 OR round(tender,2)<>tender
       OR NOT EXISTS(SELECT FROM starter_scans s JOIN walk_in_member_scan_proofs p ON p.token_hash=s.proof
       WHERE s.request_id=rid AND s.proof=starter_transition.proof AND p.distributor_id=site AND p.reseller_id=r.buyer
       AND p.used_at IS NOT NULL AND p.expires_at>clock_timestamp() AND p.created_at>=r.ready_at)
       THEN RAISE EXCEPTION 'Fresh pickup scan required'; END IF;
     PERFORM pg_advisory_xact_lock(hashtextextended('v3funds:'||site,0));
     UPDATE v3_memberships SET approved_tier='reseller',approved_at=clock_timestamp(),approved_by=site
       WHERE user_id=r.buyer AND approved_tier IS NULL AND NOT EXISTS(SELECT FROM v3_sale_submissions WHERE buyer_id=r.buyer AND approved IS NULL);
     IF NOT FOUND THEN RAISE EXCEPTION 'Member status changed'; END IF;
     ref:='UP-'||upper(replace(rid::text,'-',''));
     UPDATE starter_requests SET pickup_hash=proof WHERE id=rid;
   END IF;
   FOR line IN SELECT key,value::int n FROM jsonb_each_text(r.mix) ORDER BY key LOOP
     UPDATE inventory SET reserved_quantity=reserved_quantity-line.n,updated_at=clock_timestamp()
       WHERE owner_id=site AND product_id=line.key AND reserved_quantity>=line.n;
     IF NOT FOUND THEN RAISE EXCEPTION 'Missing reservation'; END IF;
     IF action='complete' THEN
       seq:=seq+1;
       INSERT INTO starter_lines(request_id,sku,units) VALUES(rid,line.key,line.n) RETURNING ticket INTO t;
       INSERT INTO v3_sale_submissions(ticket,proof_hash,payment_ref,method,outlet_id,buyer_id,product_id,units,price,channel,tendered)
       VALUES(t,proof||'-'||seq,ref||'-'||seq,'cash',site,r.buyer,line.key,line.n,199,'branch',
         199*line.n+CASE WHEN seq=1 THEN tender-1990 ELSE 0 END);
       UPDATE v3_sale_submissions SET approved=true,reviewer=site WHERE ticket=t AND approved IS NULL;
       IF NOT FOUND THEN RAISE EXCEPTION 'Settlement failed'; END IF;
     END IF;
   END LOOP;
   IF action='complete' THEN
     IF (SELECT sum(o.units) FROM starter_lines l JOIN v3_bottle_orders o ON o.id=l.ticket
       WHERE l.request_id=rid AND o.tier='reseller' AND o.unit_price=199) IS DISTINCT FROM 10 THEN RAISE EXCEPTION 'Incomplete receipt'; END IF;
     UPDATE starter_requests SET state='completed',receipt=ref,cash=tender,tester=true,completed_at=clock_timestamp() WHERE id=rid RETURNING * INTO r;
   ELSE
     UPDATE starter_requests SET state='cancelled',cancelled_by=actor,cancelled_at=clock_timestamp() WHERE id=rid RETURNING * INTO r;
   END IF;
 ELSE RAISE EXCEPTION 'Invalid transition'; END IF;
 RETURN r;
END $$;
REVOKE ALL ON FUNCTION public.starter_transition(text,text,uuid,jsonb,text,numeric) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.starter_transition(text,text,uuid,jsonb,text,numeric) TO hiroma_app_runtime;
COMMIT;
