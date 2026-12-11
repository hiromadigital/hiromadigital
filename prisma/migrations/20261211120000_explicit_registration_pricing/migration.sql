-- Additive registration-only pricing. NULL preserves legacy SRP/reseller pricing.
-- No issued PIN, ledger, inventory, or product price is rewritten.
-- Release under maintenance with the matching application and the following
-- 20261211121000_correct_referral_manila_date migration. Keep registration
-- paused until both schema and application checks pass. Do not activate an
-- explicit package configuration while old application instances are serving.
-- Starter example (configure through the audited Admin Packages editor):
-- customer price 2998; outlet product allocation 1730; computed PIN 1268;
-- direct referral 300; binary points 400 (PHP 200 reserve).
-- City profit is 1730 minus the issued product acquisition snapshot (1630 = 100).
-- Branch profit uses its own acquisition cost. Repeat orders keep product prices.
-- NULL configuration preserves legacy pricing. Never rewrite issued snapshots
-- to roll back; once explicit PINs exist, retain these readers/columns and issue
-- future PINs under an audited replacement configuration instead.
ALTER TABLE packages ADD COLUMN registration_customer_price DECIMAL(12,2), ADD COLUMN registration_product_value DECIMAL(12,2);
ALTER TABLE packages ADD CONSTRAINT package_explicit_registration_pricing CHECK (
 (registration_customer_price IS NULL AND registration_product_value IS NULL) OR
 (registration_customer_price IS NOT NULL AND registration_product_value IS NOT NULL AND registration_product_value > 0 AND registration_customer_price > registration_product_value AND price = registration_customer_price-registration_product_value)
);
ALTER TABLE pin_registration_product_snapshots ADD COLUMN customer_line_total_snapshot DECIMAL(12,2), ADD COLUMN outlet_line_total_snapshot DECIMAL(12,2);
ALTER TABLE pin_registration_product_snapshots ADD CONSTRAINT registration_line_allocations_paired CHECK (
 (customer_line_total_snapshot IS NULL AND outlet_line_total_snapshot IS NULL) OR
 (customer_line_total_snapshot IS NOT NULL AND outlet_line_total_snapshot IS NOT NULL AND customer_line_total_snapshot > 0 AND outlet_line_total_snapshot > 0)
);


CREATE OR REPLACE FUNCTION "registration_snapshot_is_valid"(
  snapshot JSONB,
  expected_package_id TEXT
)
RETURNS BOOLEAN AS $$
DECLARE
  item JSONB;
  seen_product_ids JSONB := '{}'::jsonb;
  product_id_value TEXT;
  quantity_value NUMERIC;
  srp_value NUMERIC;
  reseller_price_value NUMERIC;
  acquisition_price_value NUMERIC;
  customer_payment_value NUMERIC;
  reseller_value NUMERIC;
  acquisition_cost_value NUMERIC;
  pin_allocation_value NUMERIC;
  direct_allocation_value NUMERIC;
  binary_allocation_value NUMERIC;
  points_value NUMERIC;
  line_count_value NUMERIC;
  units_value NUMERIC;
  actual_line_count INTEGER := 0;
  actual_units NUMERIC := 0;
  actual_customer_payment NUMERIC := 0;
  actual_reseller_value NUMERIC := 0;
  actual_acquisition_cost NUMERIC := 0;
BEGIN
  IF snapshot IS NULL OR jsonb_typeof(snapshot) IS DISTINCT FROM 'object' THEN
    RETURN false;
  END IF;
  IF snapshot->>'version' IS DISTINCT FROM 'registration-pin-v1'
     OR snapshot->>'packageId' IS DISTINCT FROM expected_package_id
     OR COALESCE(length(btrim(snapshot->>'packageName')), 0) = 0
     OR snapshot->>'acquisitionTier' IS NULL
     OR snapshot->>'acquisitionTier' NOT IN ('admin', 'city', 'branch')
     OR jsonb_typeof(snapshot->'products') IS DISTINCT FROM 'array'
     OR jsonb_array_length(snapshot->'products') = 0 THEN
    RETURN false;
  END IF;
  IF jsonb_typeof(snapshot->'customerPayment') IS DISTINCT FROM 'number'
     OR jsonb_typeof(snapshot->'resellerValue') IS DISTINCT FROM 'number'
     OR jsonb_typeof(snapshot->'acquisitionCost') IS DISTINCT FROM 'number'
     OR jsonb_typeof(snapshot->'pinAllocation') IS DISTINCT FROM 'number'
     OR jsonb_typeof(snapshot->'directAllocation') IS DISTINCT FROM 'number'
     OR jsonb_typeof(snapshot->'binaryAllocation') IS DISTINCT FROM 'number'
     OR jsonb_typeof(snapshot->'points') IS DISTINCT FROM 'number'
     OR jsonb_typeof(snapshot->'productLineCount') IS DISTINCT FROM 'number'
     OR jsonb_typeof(snapshot->'units') IS DISTINCT FROM 'number' THEN
    RETURN false;
  END IF;

  customer_payment_value := (snapshot->>'customerPayment')::NUMERIC;
  reseller_value := (snapshot->>'resellerValue')::NUMERIC;
  acquisition_cost_value := (snapshot->>'acquisitionCost')::NUMERIC;
  pin_allocation_value := (snapshot->>'pinAllocation')::NUMERIC;
  direct_allocation_value := (snapshot->>'directAllocation')::NUMERIC;
  binary_allocation_value := (snapshot->>'binaryAllocation')::NUMERIC;
  points_value := (snapshot->>'points')::NUMERIC;
  line_count_value := (snapshot->>'productLineCount')::NUMERIC;
  units_value := (snapshot->>'units')::NUMERIC;

  IF customer_payment_value <= 0 OR reseller_value <= 0 OR acquisition_cost_value <= 0
     OR pin_allocation_value < 0 OR direct_allocation_value < 0 OR binary_allocation_value < 0
     OR points_value <= 0 OR points_value <> trunc(points_value)
     OR line_count_value <= 0 OR line_count_value <> trunc(line_count_value)
     OR units_value <= 0 OR units_value <> trunc(units_value)
     OR binary_allocation_value <> points_value * 0.5
     OR direct_allocation_value + binary_allocation_value > pin_allocation_value
     OR customer_payment_value <> reseller_value + pin_allocation_value
     OR reseller_value < acquisition_cost_value THEN
    RETURN false;
  END IF;

  FOR item IN SELECT value FROM jsonb_array_elements(snapshot->'products')
  LOOP
    IF jsonb_typeof(item) IS DISTINCT FROM 'object'
       OR jsonb_typeof(item->'product_id') IS DISTINCT FROM 'string'
       OR jsonb_typeof(item->'quantity') IS DISTINCT FROM 'number'
       OR jsonb_typeof(item->'srp_snapshot') IS DISTINCT FROM 'number'
       OR jsonb_typeof(item->'reseller_price_snapshot') IS DISTINCT FROM 'number'
       OR jsonb_typeof(item->'unit_acquisition_cost_snapshot') IS DISTINCT FROM 'number' THEN
      RETURN false;
    END IF;
    product_id_value := btrim(item->>'product_id');
    quantity_value := (item->>'quantity')::NUMERIC;
    srp_value := (item->>'srp_snapshot')::NUMERIC;
    reseller_price_value := (item->>'reseller_price_snapshot')::NUMERIC;
    IF (item->>'customer_line_total_snapshot' IS NULL) <> (item->>'outlet_line_total_snapshot' IS NULL) THEN RETURN false; END IF;
    IF item->>'customer_line_total_snapshot' IS NOT NULL THEN
      IF jsonb_typeof(item->'customer_line_total_snapshot') IS DISTINCT FROM 'number'
         OR jsonb_typeof(item->'outlet_line_total_snapshot') IS DISTINCT FROM 'number'
         OR (item->>'customer_line_total_snapshot')::NUMERIC <= 0
         OR (item->>'outlet_line_total_snapshot')::NUMERIC <= 0 THEN RETURN false; END IF;
    END IF;
    acquisition_price_value := (item->>'unit_acquisition_cost_snapshot')::NUMERIC;
    IF length(product_id_value) = 0 OR seen_product_ids ? product_id_value
       OR quantity_value <= 0 OR quantity_value <> trunc(quantity_value)
       OR srp_value <= 0 OR reseller_price_value <= 0 OR acquisition_price_value <= 0 THEN
      RETURN false;
    END IF;
    seen_product_ids := seen_product_ids || jsonb_build_object(product_id_value, true);
    actual_line_count := actual_line_count + 1;
    actual_units := actual_units + quantity_value;
    actual_customer_payment := actual_customer_payment + COALESCE((item->>'customer_line_total_snapshot')::NUMERIC, srp_value * quantity_value);
    actual_reseller_value := actual_reseller_value + COALESCE((item->>'outlet_line_total_snapshot')::NUMERIC, reseller_price_value * quantity_value);
    actual_acquisition_cost := actual_acquisition_cost + (acquisition_price_value * quantity_value);
  END LOOP;

  RETURN actual_line_count = line_count_value
    AND actual_units = units_value
    AND actual_customer_payment = customer_payment_value
    AND actual_reseller_value = reseller_value
    AND actual_acquisition_cost = acquisition_cost_value;
EXCEPTION WHEN OTHERS THEN
  RETURN false;
END;
$$ LANGUAGE plpgsql IMMUTABLE;

CREATE OR REPLACE FUNCTION "registration_snapshot_matches_pin"(
  snapshot JSONB,
  target_pin_id TEXT
)
RETURNS BOOLEAN AS $$
DECLARE
  issued RECORD;
  item JSONB;
  sealed_count INTEGER;
BEGIN
  SELECT * INTO issued FROM "pins" WHERE "id" = target_pin_id FOR SHARE;
  IF NOT FOUND OR issued."pin_type" <> 'registration'
     OR NOT "registration_snapshot_is_valid"(snapshot, issued."package_id") THEN
    RETURN false;
  END IF;

  IF snapshot->>'packageName' IS DISTINCT FROM issued."registration_package_name_snapshot"
     OR snapshot->>'acquisitionTier' IS DISTINCT FROM issued."registration_acquisition_tier_snapshot"
     OR (snapshot->>'customerPayment')::DECIMAL(12,2) IS DISTINCT FROM issued."registration_customer_payment_snapshot"
     OR (snapshot->>'resellerValue')::DECIMAL(12,2) IS DISTINCT FROM issued."registration_reseller_value_snapshot"
     OR (snapshot->>'acquisitionCost')::DECIMAL(12,2) IS DISTINCT FROM issued."registration_acquisition_cost_snapshot"
     OR (snapshot->>'pinAllocation')::DECIMAL(12,2) IS DISTINCT FROM issued."pin_allocation_snapshot"
     OR (snapshot->>'directAllocation')::DECIMAL(12,2) IS DISTINCT FROM issued."registration_direct_allocation_snapshot"
     OR (snapshot->>'binaryAllocation')::DECIMAL(12,2) IS DISTINCT FROM issued."registration_binary_allocation_snapshot"
     OR (snapshot->>'points')::INTEGER IS DISTINCT FROM issued."registration_points_snapshot"
     OR (snapshot->>'productLineCount')::INTEGER IS DISTINCT FROM issued."registration_product_line_count_snapshot"
     OR (snapshot->>'units')::INTEGER IS DISTINCT FROM issued."registration_units_snapshot" THEN
    RETURN false;
  END IF;

  SELECT COUNT(*)::INTEGER INTO sealed_count
  FROM "pin_registration_product_snapshots"
  WHERE "pin_id" = issued."id";
  IF sealed_count <> issued."registration_product_line_count_snapshot" THEN
    RETURN false;
  END IF;

  FOR item IN SELECT value FROM jsonb_array_elements(snapshot->'products')
  LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM "pin_registration_product_snapshots" sealed
      WHERE sealed."pin_id" = issued."id"
        AND sealed."product_id" = item->>'product_id'
        AND sealed."quantity" = (item->>'quantity')::INTEGER
        AND sealed."customer_line_total_snapshot" IS NOT DISTINCT FROM (item->>'customer_line_total_snapshot')::DECIMAL(12,2)
        AND sealed."outlet_line_total_snapshot" IS NOT DISTINCT FROM (item->>'outlet_line_total_snapshot')::DECIMAL(12,2)
        AND sealed."srp_snapshot" = (item->>'srp_snapshot')::DECIMAL(12,2)
        AND sealed."reseller_price_snapshot" = (item->>'reseller_price_snapshot')::DECIMAL(12,2)
        AND sealed."unit_acquisition_cost_snapshot" = (item->>'unit_acquisition_cost_snapshot')::DECIMAL(12,2)
    ) THEN
      RETURN false;
    END IF;
  END LOOP;
  RETURN true;
EXCEPTION WHEN OTHERS THEN
  RETURN false;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION "validate_registration_pin_snapshot"()
RETURNS TRIGGER AS $$
DECLARE
  totals RECORD;
BEGIN
  IF NEW."pin_type" <> 'registration' THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT'
     AND NEW."status" NOT IN ('unused'::"PinStatus", 'in_transit'::"PinStatus") THEN
    RAISE EXCEPTION 'A registration PIN must be issued unused or in transit with a complete immutable snapshot.' USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW."status" IN ('cancelled'::"PinStatus", 'expired'::"PinStatus") THEN
    RETURN NEW;
  END IF;
  IF NEW."pin_allocation_snapshot" IS NULL
     OR NEW."registration_package_name_snapshot" IS NULL
     OR NEW."registration_customer_payment_snapshot" IS NULL
     OR NEW."registration_reseller_value_snapshot" IS NULL
     OR NEW."registration_acquisition_cost_snapshot" IS NULL
     OR NEW."registration_acquisition_tier_snapshot" IS NULL
     OR NEW."registration_acquisition_tier_snapshot" NOT IN ('admin', 'city', 'branch')
     OR NEW."registration_direct_allocation_snapshot" IS NULL
     OR NEW."registration_binary_allocation_snapshot" IS NULL
     OR NEW."registration_points_snapshot" IS NULL
     OR NEW."registration_points_snapshot" <= 0
     OR NEW."registration_product_line_count_snapshot" IS NULL
     OR NEW."registration_product_line_count_snapshot" <= 0
     OR NEW."registration_units_snapshot" IS NULL
     OR NEW."registration_units_snapshot" <= 0
     OR NEW."registration_customer_payment_snapshot" <> NEW."registration_reseller_value_snapshot" + NEW."pin_allocation_snapshot"
     OR NEW."registration_binary_allocation_snapshot" <> NEW."registration_points_snapshot" * 0.5
     OR NEW."registration_direct_allocation_snapshot" + NEW."registration_binary_allocation_snapshot" > NEW."pin_allocation_snapshot"
     OR NEW."registration_reseller_value_snapshot" < NEW."registration_acquisition_cost_snapshot" THEN
    RAISE EXCEPTION 'Registration PIN snapshot is missing, inconsistent, or underfunded.' USING ERRCODE = '23514';
  END IF;
  SELECT
    COUNT(*)::INTEGER AS product_count,
    COALESCE(SUM("quantity"), 0)::INTEGER AS units,
    COALESCE(SUM(COALESCE("customer_line_total_snapshot", "srp_snapshot" * "quantity")), 0)::DECIMAL(12,2) AS customer_payment,
    COALESCE(SUM(COALESCE("outlet_line_total_snapshot", "reseller_price_snapshot" * "quantity")), 0)::DECIMAL(12,2) AS reseller_value,
    COALESCE(SUM("unit_acquisition_cost_snapshot" * "quantity"), 0)::DECIMAL(12,2) AS acquisition_cost
  INTO totals
  FROM "pin_registration_product_snapshots"
  WHERE "pin_id" = NEW."id";
  IF totals.product_count <> NEW."registration_product_line_count_snapshot"
     OR totals.units <> NEW."registration_units_snapshot"
     OR totals.customer_payment <> NEW."registration_customer_payment_snapshot"
     OR totals.reseller_value <> NEW."registration_reseller_value_snapshot"
     OR totals.acquisition_cost <> NEW."registration_acquisition_cost_snapshot" THEN
    RAISE EXCEPTION 'Registration PIN product snapshot does not match its financial totals.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION "validate_registration_pin_after_product_snapshot"()
RETURNS TRIGGER AS $$
DECLARE
  issued RECORD;
  totals RECORD;
BEGIN
  SELECT * INTO issued FROM "pins" WHERE "id" = NEW."pin_id";
  IF NOT FOUND OR issued."pin_type" <> 'registration'
     OR issued."status" NOT IN ('unused'::"PinStatus", 'in_transit'::"PinStatus") THEN
    RAISE EXCEPTION 'Registration product snapshots belong only to a newly issued unused or in-transit registration PIN.' USING ERRCODE = '23514';
  END IF;
  SELECT
    COUNT(*)::INTEGER AS product_count,
    COALESCE(SUM("quantity"), 0)::INTEGER AS units,
    COALESCE(SUM(COALESCE("customer_line_total_snapshot", "srp_snapshot" * "quantity")), 0)::DECIMAL(12,2) AS customer_payment,
    COALESCE(SUM(COALESCE("outlet_line_total_snapshot", "reseller_price_snapshot" * "quantity")), 0)::DECIMAL(12,2) AS reseller_value,
    COALESCE(SUM("unit_acquisition_cost_snapshot" * "quantity"), 0)::DECIMAL(12,2) AS acquisition_cost
  INTO totals
  FROM "pin_registration_product_snapshots" WHERE "pin_id" = NEW."pin_id";
  IF totals.product_count <> issued."registration_product_line_count_snapshot"
     OR totals.units <> issued."registration_units_snapshot"
     OR totals.customer_payment <> issued."registration_customer_payment_snapshot"
     OR totals.reseller_value <> issued."registration_reseller_value_snapshot"
     OR totals.acquisition_cost <> issued."registration_acquisition_cost_snapshot" THEN
    RAISE EXCEPTION 'Registration PIN product rows do not match the immutable PIN totals.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
