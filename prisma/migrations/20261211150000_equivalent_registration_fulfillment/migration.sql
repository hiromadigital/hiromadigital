-- Append-only fulfillment evidence; never rewrite paid PIN contracts or history.
CREATE TABLE public.registration_pin_fulfillments (
  pin_id text PRIMARY KEY REFERENCES public.pins(id),
  owner_id text NOT NULL REFERENCES public.users(id),
  actor_id text NOT NULL REFERENCES public.users(id),
  snapshot jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);
REVOKE ALL ON public.registration_pin_fulfillments FROM PUBLIC;

CREATE FUNCTION public.validate_registration_pin_fulfillment() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  p public.pins%ROWTYPE;
  line jsonb;
  sku record;
  original_srp numeric;
  original_reseller numeric;
  actual_srp numeric := 0;
  actual_reseller numeric := 0;
  actual_cost numeric := 0;
  current_count integer;
BEGIN
  SELECT * INTO p FROM public.pins WHERE id = NEW.pin_id FOR UPDATE;
  IF NOT FOUND OR p.status <> 'unused' OR p.pin_type <> 'registration'
    OR p.city_dist_id <> NEW.owner_id
    OR EXISTS (SELECT 1 FROM public.pos_registration_intakes WHERE pin_id = p.id)
    OR NOT public.registration_snapshot_is_valid(NEW.snapshot, p.package_id) THEN
    RAISE EXCEPTION 'PIN is unavailable for package substitution.' USING ERRCODE = '23514';
  END IF;
  -- This row lock serializes catalog edits with the redemption decision.
  PERFORM 1 FROM public.packages WHERE id = p.package_id FOR SHARE;
  IF NEW.snapshot->>'packageName' IS DISTINCT FROM p.registration_package_name_snapshot
    OR NEW.snapshot->>'acquisitionTier' IS DISTINCT FROM p.registration_acquisition_tier_snapshot
    OR (NEW.snapshot->>'customerPayment')::numeric IS DISTINCT FROM p.registration_customer_payment_snapshot
    OR (NEW.snapshot->>'resellerValue')::numeric IS DISTINCT FROM p.registration_reseller_value_snapshot
    OR (NEW.snapshot->>'acquisitionCost')::numeric IS DISTINCT FROM p.registration_acquisition_cost_snapshot
    OR (NEW.snapshot->>'pinAllocation')::numeric IS DISTINCT FROM p.pin_allocation_snapshot
    OR (NEW.snapshot->>'directAllocation')::numeric IS DISTINCT FROM p.registration_direct_allocation_snapshot
    OR (NEW.snapshot->>'binaryAllocation')::numeric IS DISTINCT FROM p.registration_binary_allocation_snapshot
    OR (NEW.snapshot->>'points')::integer IS DISTINCT FROM p.registration_points_snapshot
    OR (NEW.snapshot->>'units')::integer IS DISTINCT FROM p.registration_units_snapshot THEN
    RAISE EXCEPTION 'Package substitution cannot change paid economics or quantity.' USING ERRCODE = '23514';
  END IF;
  SELECT count(*) INTO current_count FROM public.package_products WHERE package_id = p.package_id;
  IF current_count <> jsonb_array_length(NEW.snapshot->'products') THEN
    RAISE EXCEPTION 'Package changed; verify the PIN again.' USING ERRCODE = '23514';
  END IF;
  FOR line IN SELECT value FROM jsonb_array_elements(NEW.snapshot->'products') LOOP
    SELECT pp.quantity, pr.price, COALESCE(NULLIF(pr.reseller_price,0),pr.price) AS reseller_price,
      CASE p.registration_acquisition_tier_snapshot
        WHEN 'city' THEN COALESCE(NULLIF(pr.city_price,0),pr.cost_price)
        WHEN 'branch' THEN COALESCE(NULLIF(pr.branch_price,0),pr.cost_price)
        ELSE pr.cost_price END AS acquisition_cost
    INTO sku FROM public.package_products pp JOIN public.products pr ON pr.id=pp.product_id
    WHERE pp.package_id=p.package_id AND pp.product_id=line->>'product_id' FOR SHARE OF pp, pr;
    IF NOT FOUND OR sku.quantity <> (line->>'quantity')::integer
      OR sku.price <> (line->>'srp_snapshot')::numeric
      OR sku.reseller_price <> (line->>'reseller_price_snapshot')::numeric
      OR sku.acquisition_cost <> (line->>'unit_acquisition_cost_snapshot')::numeric THEN
      RAISE EXCEPTION 'Package changed; verify the PIN again.' USING ERRCODE = '23514';
    END IF;
    actual_srp := actual_srp + sku.price * sku.quantity;
    actual_reseller := actual_reseller + sku.reseller_price * sku.quantity;
    actual_cost := actual_cost + sku.acquisition_cost * sku.quantity;
  END LOOP;
  SELECT sum(srp_snapshot*quantity),sum(reseller_price_snapshot*quantity)
    INTO original_srp,original_reseller FROM public.pin_registration_product_snapshots WHERE pin_id=p.id;
  IF actual_srp IS DISTINCT FROM original_srp OR actual_reseller IS DISTINCT FROM original_reseller
    OR actual_cost IS DISTINCT FROM p.registration_acquisition_cost_snapshot THEN
    RAISE EXCEPTION 'Non-equivalent substitution requires Admin pricing review.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER registration_pin_fulfillment_validate BEFORE INSERT ON public.registration_pin_fulfillments
FOR EACH ROW EXECUTE FUNCTION public.validate_registration_pin_fulfillment();
CREATE TRIGGER registration_pin_fulfillment_immutable BEFORE UPDATE OR DELETE ON public.registration_pin_fulfillments
FOR EACH ROW EXECUTE FUNCTION public.reject_financial_history_change();
CREATE TRIGGER registration_pin_fulfillment_no_truncate BEFORE TRUNCATE ON public.registration_pin_fulfillments
FOR EACH STATEMENT EXECUTE FUNCTION public.reject_financial_history_change();

CREATE FUNCTION public.verify_registration_pin_fulfillment_commit() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.pins p JOIN public.registration_financials f ON f.pin_id=p.id
    WHERE p.id=NEW.pin_id AND p.status='used' AND f.city_dist_id=NEW.owner_id) THEN
    RAISE EXCEPTION 'Fulfillment must commit with its completed registration.' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER registration_pin_fulfillment_commit AFTER INSERT ON public.registration_pin_fulfillments
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.verify_registration_pin_fulfillment_commit();

-- Inventory reserve accounting must use the actual sealed release bundle.
CREATE FUNCTION public.registration_pin_release_products(source_pin text)
RETURNS TABLE(product_id text, quantity integer) LANGUAGE sql STABLE
SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT item->>'product_id',(item->>'quantity')::integer
  FROM public.registration_pin_fulfillments f, jsonb_array_elements(f.snapshot->'products') item
  WHERE f.pin_id=source_pin
  UNION ALL
  SELECT s.product_id,s.quantity FROM public.pin_registration_product_snapshots s
  WHERE s.pin_id=source_pin AND NOT EXISTS (SELECT 1 FROM public.registration_pin_fulfillments f WHERE f.pin_id=source_pin)
$$;

DO $$
DECLARE definition text;
BEGIN
  SELECT pg_get_functiondef('public.retain_product_binary_package_stock()'::regprocedure) INTO definition;
  IF position('JOIN public.pin_registration_product_snapshots i ON i.pin_id=p.id' in definition)=0 THEN
    RAISE EXCEPTION 'Unexpected package reserve function definition; migration requires review.';
  END IF;
  definition := replace(definition, 'JOIN public.pin_registration_product_snapshots i ON i.pin_id=p.id',
    'JOIN LATERAL public.registration_pin_release_products(p.id) i ON true');
  EXECUTE definition;
  SELECT pg_get_functiondef('public.configure_financial_runtime_role(text)'::regprocedure) INTO definition;
  IF position('''registration_financials'',' in definition)=0 THEN
    RAISE EXCEPTION 'Unexpected runtime-role provisioning definition; migration requires review.';
  END IF;
  EXECUTE replace(definition, '''registration_financials'',', '''registration_financials'', ''registration_pin_fulfillments'',');
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='hiroma_app_runtime') THEN
    GRANT SELECT,INSERT ON public.registration_pin_fulfillments TO hiroma_app_runtime;
    GRANT EXECUTE ON FUNCTION public.registration_pin_release_products(text) TO hiroma_app_runtime;
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.validate_registration_pin_fulfillment() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.verify_registration_pin_fulfillment_commit() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.registration_pin_release_products(text) FROM PUBLIC;
