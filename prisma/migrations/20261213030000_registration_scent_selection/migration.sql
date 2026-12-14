BEGIN;
CREATE TABLE public.registration_scent_options (
  package_id text NOT NULL REFERENCES public.packages(id),
  product_id text NOT NULL REFERENCES public.products(id),
  PRIMARY KEY(package_id,product_id)
);
REVOKE ALL ON public.registration_scent_options FROM PUBLIC;
DO $$ DECLARE r text; d text; BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON public.registration_scent_options FROM %I',r); END IF;
  END LOOP;
  SELECT pg_get_functiondef('public.configure_financial_runtime_role(text)'::regprocedure) INTO d;
  IF position('''registration_pin_fulfillments'',' IN d)=0 THEN RAISE EXCEPTION 'Fulfillment runtime configuration is required.'; END IF;
  d:=replace(d,'REVOKE ALL ON FUNCTION public.configure_financial_runtime_role(text) FROM PUBLIC;',
    'EXECUTE format(''REVOKE TRUNCATE ON public.registration_scent_options FROM %I'',runtime_name); REVOKE ALL ON FUNCTION public.configure_financial_runtime_role(text) FROM PUBLIC;');
  EXECUTE d;
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='hiroma_app_runtime') THEN GRANT SELECT,INSERT,UPDATE,DELETE ON public.registration_scent_options TO hiroma_app_runtime; END IF;
END $$;
-- Existing multi-bottle fulfillment continues unchanged. One-bottle selections
-- must preserve every frozen financial amount and belong to the Admin allowlist.
DO $$ DECLARE d text; old_query text; new_query text; BEGIN
 SELECT pg_get_functiondef('public.validate_registration_pin_fulfillment()'::regprocedure) INTO d;
 IF position('IF current_count <> jsonb_array_length' IN d)=0 THEN RAISE EXCEPTION 'Unexpected fulfillment validator.'; END IF;
 d:=replace(d,'IF current_count <> jsonb_array_length','IF p.registration_units_snapshot <> 1 AND current_count <> jsonb_array_length');
 old_query:=$q$SELECT pp.quantity, pr.price$q$;
 new_query:=$q$IF p.registration_units_snapshot=1 AND EXISTS(SELECT 1 FROM public.registration_scent_options WHERE package_id=p.package_id) THEN
    SELECT 1 AS quantity, pr.price, COALESCE(NULLIF(pr.reseller_price,0),pr.price) AS reseller_price,
      CASE p.registration_acquisition_tier_snapshot WHEN 'city' THEN COALESCE(NULLIF(pr.city_price,0),pr.cost_price)
      WHEN 'branch' THEN COALESCE(NULLIF(pr.branch_price,0),pr.cost_price) ELSE pr.cost_price END AS acquisition_cost
    INTO sku FROM public.products pr JOIN public.registration_scent_options choice ON choice.product_id=pr.id AND choice.package_id=p.package_id
    WHERE pr.id=line->>'product_id' AND pr.is_active AND pr.binary_eligible FOR SHARE OF pr, choice;
    ELSE
    SELECT pp.quantity, pr.price$q$;
 IF position(old_query IN d)=0 OR position('FOR SHARE OF pp, pr;' IN d)=0 THEN RAISE EXCEPTION 'Unexpected fulfillment product validator.'; END IF;
 d:=replace(d,old_query,new_query);
 d:=replace(d,'FOR SHARE OF pp, pr;','FOR SHARE OF pp, pr; END IF;');
 EXECUTE d;
END $$;
CREATE FUNCTION public.guard_one_bottle_scent_pin() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF NEW.pin_type='registration' AND EXISTS(SELECT 1 FROM public.registration_scent_options WHERE package_id=NEW.package_id)
   AND (NEW.registration_units_snapshot IS DISTINCT FROM 1 OR NEW.registration_product_line_count_snapshot IS DISTINCT FROM 1) THEN
   RAISE EXCEPTION 'Customer-choice registration requires exactly one bottle.' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER one_bottle_scent_pin BEFORE INSERT ON public.pins FOR EACH ROW EXECUTE FUNCTION public.guard_one_bottle_scent_pin();
REVOKE ALL ON FUNCTION public.guard_one_bottle_scent_pin() FROM PUBLIC;
COMMIT;
