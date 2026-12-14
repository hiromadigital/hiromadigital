BEGIN;
-- New, paid one-bottle registrations only. Login and suspension remain independent.
CREATE TABLE public.member_activation (
  user_id text PRIMARY KEY REFERENCES public.users(id),
  pin_id text UNIQUE NOT NULL REFERENCES public.pins(id),
  goal integer NOT NULL DEFAULT 10 CHECK(goal>1),
  bottles integer NOT NULL DEFAULT 1 CHECK(bottles BETWEEN 1 AND goal),
  activated_at timestamptz,
  CHECK((activated_at IS NOT NULL)=(bottles=goal))
);
CREATE TABLE public.activation_purchases (
  order_id text PRIMARY KEY REFERENCES public.orders(id),
  user_id text NOT NULL REFERENCES public.member_activation(user_id),
  bottles integer NOT NULL CHECK(bottles>0),
  verified_at timestamptz NOT NULL,
  progress_after integer NOT NULL
);
CREATE FUNCTION public.open_member_activation() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF NEW.compensation_retirement_version IS NOT NULL AND NEW.payment_status='paid'
    AND NEW.package_units_snapshot=1 AND NEW.customer_payment=249 AND NEW.binary_points_per_pair=0
    AND NEW.allocation_snapshot_source='registration' THEN
    INSERT INTO public.member_activation(user_id,pin_id) VALUES(NEW.reseller_id,NEW.pin_id);
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER open_member_activation AFTER INSERT ON public.registration_financials
FOR EACH ROW EXECUTE FUNCTION public.open_member_activation();

-- Serialize pending purchases. An order crossing the threshold must be split.
CREATE FUNCTION public.check_activation_item() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE m public.member_activation%ROWTYPE; seller text; outstanding bigint;
BEGIN
  SELECT a.* INTO m FROM public.member_activation a JOIN public.orders o ON o.buyer_id=a.user_id
    WHERE o.id=NEW.order_id FOR UPDATE OF a;
  IF NOT FOUND THEN RETURN NEW; END IF;
  IF m.activated_at IS NOT NULL THEN
    IF NEW.unit_price<>199 AND EXISTS(SELECT 1 FROM public.products WHERE id=NEW.product_id AND binary_eligible AND price=249) THEN
      RAISE EXCEPTION 'Member price changed. Refresh checkout.' USING ERRCODE='23514';
    END IF;
    RETURN NEW;
  END IF;
  SELECT seller_id INTO seller FROM public.orders WHERE id=NEW.order_id;
  IF NOT EXISTS(SELECT 1 FROM public.users u LEFT JOIN public.distributor_profiles d ON d.user_id=u.id
    WHERE u.id=seller AND (u.role='admin' OR (d.dist_level='branch' AND d.is_active))) THEN
    RAISE EXCEPTION 'Activation purchases require a company outlet.' USING ERRCODE='23514';
  END IF;
  IF NEW.unit_price<>249 OR NEW.subtotal<>249*NEW.quantity OR NOT EXISTS(
    SELECT 1 FROM public.products WHERE id=NEW.product_id AND binary_eligible AND pu_value=1 AND price=249 AND is_active) THEN
    RAISE EXCEPTION 'Invalid activation purchase.' USING ERRCODE='23514';
  END IF;
  SELECT coalesce(sum(i.quantity),0) INTO outstanding FROM public.orders o JOIN public.order_items i ON i.order_id=o.id
    WHERE o.buyer_id=m.user_id AND o.status<>'cancelled' AND i.id<>NEW.id
      AND NOT EXISTS(SELECT 1 FROM public.activation_purchases ap WHERE ap.order_id=o.id);
  IF outstanding+NEW.quantity+m.bottles>m.goal THEN RAISE EXCEPTION 'Complete existing activation purchases first.' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER check_activation_item BEFORE INSERT OR UPDATE OF unit_price,quantity,product_id,order_id,subtotal
ON public.order_items FOR EACH ROW EXECUTE FUNCTION public.check_activation_item();

CREATE FUNCTION public.guard_activation_commission() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF NEW.type IN ('multilevel','binary_pairing') AND EXISTS (
    SELECT 1 FROM public.member_activation WHERE user_id=NEW.user_id AND activated_at IS NULL
  ) THEN RAISE EXCEPTION 'Membership activation required for commissions.' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_activation_commission() FROM PUBLIC;
CREATE TRIGGER guard_activation_commission BEFORE INSERT ON public.commissions
FOR EACH ROW EXECUTE FUNCTION public.guard_activation_commission();

CREATE FUNCTION public.credit_activation_purchase() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE sale record; m public.member_activation%ROWTYPE;
BEGIN
  SELECT j.order_id,j.buyer_user_id,j.eligible_units_snapshot AS units INTO sale
    FROM public.product_binary_settlement_jobs j JOIN public.orders o ON o.id=j.order_id
    WHERE j.id=NEW.settlement_job_id AND j.qualification_status='qualified_paid_delivery'
      AND o.status='delivered' AND o.payment_status='paid' AND o.buyer_id=j.buyer_user_id;
  IF NOT FOUND THEN RETURN NEW; END IF;
  SELECT * INTO m FROM public.member_activation WHERE user_id=sale.buyer_user_id FOR UPDATE;
  IF NOT FOUND OR m.activated_at IS NOT NULL THEN RETURN NEW; END IF;
  INSERT INTO public.activation_purchases VALUES(sale.order_id,m.user_id,sale.units,NEW.qualified_at,m.bottles+sale.units)
    ON CONFLICT(order_id) DO NOTHING;
  IF FOUND THEN
    UPDATE public.member_activation SET bottles=bottles+sale.units,
      activated_at=CASE WHEN bottles+sale.units=goal THEN clock_timestamp() END WHERE user_id=m.user_id;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER credit_activation_purchase AFTER INSERT ON public.unilevel_qualified_orders
FOR EACH ROW EXECUTE FUNCTION public.credit_activation_purchase();

DO $$ DECLARE d text;
BEGIN
  SELECT pg_get_functiondef('public.capture_unilevel_qualification()'::regprocedure) INTO d;
  IF position('profile.is_active IS DISTINCT FROM true' in d)=0 THEN RAISE EXCEPTION 'Unexpected Unilevel policy'; END IF;
  EXECUTE replace(d,'profile.is_active IS DISTINCT FROM true','profile.is_active IS DISTINCT FROM true OR EXISTS (
    SELECT 1 FROM public.member_activation a WHERE a.user_id=sponsor.user_id AND (a.activated_at IS NULL OR a.activated_at>NEW.qualified_at))');
  SELECT pg_get_functiondef('public.product_binary_weekly_pair_eligible(text)'::regprocedure) INTO d;
  IF position('WHERE u.id = recipient' in d)=0 THEN RAISE EXCEPTION 'Unexpected Product Binary policy'; END IF;
  EXECUTE replace(d,'WHERE u.id = recipient','WHERE NOT EXISTS (SELECT 1 FROM public.member_activation a WHERE a.user_id=recipient AND a.activated_at IS NULL) AND u.id = recipient');
END $$;
REVOKE ALL ON public.member_activation,public.activation_purchases FROM PUBLIC;
REVOKE ALL ON FUNCTION public.open_member_activation(),public.check_activation_item(),public.credit_activation_purchase() FROM PUBLIC;
DO $$ DECLARE r text; d text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated','hiroma_app_runtime'] LOOP
    IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN
      EXECUTE format('REVOKE ALL ON public.member_activation,public.activation_purchases FROM %I',r);
      IF r='hiroma_app_runtime' THEN GRANT SELECT ON public.member_activation,public.activation_purchases TO hiroma_app_runtime; END IF;
    END IF;
  END LOOP;
  SELECT pg_get_functiondef('public.configure_financial_runtime_role(text)'::regprocedure) INTO d;
  IF position('REVOKE ALL ON FUNCTION public.configure_financial_runtime_role(text) FROM PUBLIC;' in d)=0 THEN RAISE EXCEPTION 'Unexpected role configuration'; END IF;
  EXECUTE replace(d,'REVOKE ALL ON FUNCTION public.configure_financial_runtime_role(text) FROM PUBLIC;',
    'EXECUTE format(''REVOKE ALL ON public.member_activation,public.activation_purchases FROM %I'',runtime_name);
     EXECUTE format(''GRANT SELECT ON public.member_activation,public.activation_purchases TO %I'',runtime_name);
     REVOKE ALL ON FUNCTION public.configure_financial_runtime_role(text) FROM PUBLIC;');
END $$;
COMMIT;
