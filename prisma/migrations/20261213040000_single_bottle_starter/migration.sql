BEGIN;
ALTER TABLE public.packages ADD COLUMN single_bottle_starter boolean NOT NULL DEFAULT false;
-- Keep positive-point legacy contracts valid. Zero points require the retired
-- Starter and one unit. No issued PIN or catalog row is rewritten here.
DO $$
DECLARE d text;
BEGIN
  SELECT pg_get_functiondef('public.registration_snapshot_is_valid(jsonb,text)'::regprocedure) INTO d;
  IF position('points_value <= 0' in d)=0 THEN RAISE EXCEPTION 'Unexpected registration snapshot validator'; END IF;
  EXECUTE replace(d,'points_value <= 0','points_value < 0 OR (points_value = 0 AND (direct_allocation_value <> 0 OR units_value <> 1 OR customer_payment_value <> 249))');
  SELECT pg_get_functiondef('public.validate_registration_pin_snapshot()'::regprocedure) INTO d;
  IF position('NEW."registration_points_snapshot" <= 0' in d)=0 THEN RAISE EXCEPTION 'Unexpected PIN validator'; END IF;
  EXECUTE replace(d,'NEW."registration_points_snapshot" <= 0',$check$NEW.registration_points_snapshot < 0
    OR (NEW.registration_points_snapshot = 0 AND (
      NEW.registration_units_snapshot IS DISTINCT FROM 1 OR NEW.registration_direct_allocation_snapshot IS DISTINCT FROM 0
      OR NOT EXISTS (SELECT 1 FROM public.compensation_retirements r
        WHERE r.registration_package_id=NEW.package_id AND r.effective_at<=transaction_timestamp())
      OR (TG_OP='INSERT' AND NOT EXISTS (SELECT 1 FROM public.packages pkg
        JOIN public.registration_scent_options so ON so.package_id=pkg.id
        WHERE pkg.id=NEW.package_id AND pkg.single_bottle_starter
          AND pkg.registration_customer_price=NEW.registration_customer_payment_snapshot
          AND NEW.registration_customer_payment_snapshot=249))
    ))$check$);
END $$;
CREATE FUNCTION public.single_bottle_starter_ready() RETURNS boolean LANGUAGE sql IMMUTABLE AS 'SELECT true';
COMMIT;
