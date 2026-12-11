-- Explicit registration allocations belong only to franchise City Distributors.
-- packages.price remains the standard/Branch PIN allocation; do not rewrite it.
ALTER TABLE packages DROP CONSTRAINT package_explicit_registration_pricing;
ALTER TABLE packages ADD CONSTRAINT package_explicit_registration_pricing CHECK (
 (registration_customer_price IS NULL AND registration_product_value IS NULL) OR
 (registration_customer_price IS NOT NULL AND registration_product_value IS NOT NULL AND registration_product_value > 0 AND registration_customer_price > registration_product_value)
);

-- New registration-only line overrides may only be issued to franchise City
-- Distributors. Existing immutable snapshots are never updated or deleted.
CREATE FUNCTION public.enforce_city_registration_pricing_scope()
RETURNS TRIGGER LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE tier text;
BEGIN
  IF NEW.customer_line_total_snapshot IS NOT NULL OR NEW.outlet_line_total_snapshot IS NOT NULL THEN
    SELECT registration_acquisition_tier_snapshot INTO tier FROM public.pins WHERE id=NEW.pin_id;
    IF tier IS DISTINCT FROM 'city' THEN
      RAISE EXCEPTION 'Only City Distributor registration PINs may use registration-only line allocations.' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.enforce_city_registration_pricing_scope() FROM PUBLIC;
CREATE TRIGGER pin_registration_city_pricing_scope
BEFORE INSERT ON public.pin_registration_product_snapshots
FOR EACH ROW EXECUTE FUNCTION public.enforce_city_registration_pricing_scope();
