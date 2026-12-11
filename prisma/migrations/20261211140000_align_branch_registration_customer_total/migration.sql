-- Customer registration total is shared by City and company-owned Branches.
-- City-only discounted product retention must never be applied to a Branch.
-- Existing issued PINs and immutable financial records are not modified.
CREATE OR REPLACE FUNCTION public.enforce_city_registration_pricing_scope()
RETURNS TRIGGER LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE tier text;
BEGIN
  IF NEW.customer_line_total_snapshot IS NOT NULL OR NEW.outlet_line_total_snapshot IS NOT NULL THEN
    SELECT registration_acquisition_tier_snapshot INTO tier FROM public.pins WHERE id=NEW.pin_id;
    IF tier = 'branch' AND NEW.outlet_line_total_snapshot = NEW.reseller_price_snapshot * NEW.quantity THEN
      RETURN NEW;
    END IF;
    IF tier IS DISTINCT FROM 'city' THEN
      RAISE EXCEPTION 'Branch registration must retain the regular reseller product value; City discounts cannot apply.' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
