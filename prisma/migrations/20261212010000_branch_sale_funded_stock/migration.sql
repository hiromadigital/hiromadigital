-- Branch custody does not create cash or commissions. Preserve old funded stock
-- lots; new receipts are ordinary physical inventory, funded on qualifying resale.
DROP TRIGGER inventory_transfers_earmark_product_binary_branch ON public.inventory_transfers;

CREATE TABLE public.branch_product_sale_funding (
  order_event_id uuid PRIMARY KEY REFERENCES public.product_binary_order_events(id) DEFERRABLE INITIALLY DEFERRED,
  order_id text NOT NULL UNIQUE REFERENCES public.orders(id),
  units integer NOT NULL CHECK (units > 0),
  levels integer NOT NULL CHECK (levels BETWEEN 1 AND 10),
  binary_amount numeric(12,2) GENERATED ALWAYS AS (units::numeric * 5) STORED,
  unilevel_amount numeric(12,2) GENERATED ALWAYS AS (units::numeric * levels) STORED,
  company_margin_snapshot numeric(12,2) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
  CHECK(company_margin_snapshot >= units::numeric * (5 + levels))
);
REVOKE ALL ON public.branch_product_sale_funding FROM PUBLIC;

CREATE FUNCTION public.validate_branch_product_sale_funding() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE sale record; legacy_units integer; margin numeric;
BEGIN
  SELECT e.order_id,e.eligible_units,e.settlement_job_id,o.seller_id,q.levels
    INTO sale FROM public.product_binary_order_events e
    JOIN public.orders o ON o.id=e.order_id
    JOIN public.users u ON u.id=o.seller_id
    JOIN public.distributor_profiles dp ON dp.user_id=u.id AND dp.dist_level::text='branch'
    JOIN public.product_binary_settlement_jobs job ON job.id=e.settlement_job_id
    JOIN public.unilevel_qualified_orders q ON q.settlement_job_id=job.id
    WHERE e.id=NEW.order_event_id AND u.role='city'
      AND o.status::text='delivered' AND o.payment_status='paid'
      AND o.paid_at IS NOT NULL AND o.delivered_at IS NOT NULL
      AND o.financial_purpose='commerce' AND NOT o.is_non_member_sale
      AND job.qualification_status='qualified_paid_delivery'
      AND job.snapshot_version='product-binary-order-v1'
    FOR SHARE OF o;
  IF NOT FOUND OR NEW.order_id IS DISTINCT FROM sale.order_id OR NEW.levels IS DISTINCT FROM sale.levels THEN
    RAISE EXCEPTION 'Branch reserve requires a qualified paid-delivered reseller sale.' USING ERRCODE='23514';
  END IF;
  SELECT COALESCE(sum(units),0)::integer INTO legacy_units
    FROM public.product_binary_inventory_reserve_transfers WHERE order_event_id=NEW.order_event_id;
  IF NEW.units IS DISTINCT FROM sale.eligible_units-legacy_units THEN
    RAISE EXCEPTION 'Branch sale reserve cannot fund the same units twice.' USING ERRCODE='23514';
  END IF;
  SELECT COALESCE(sum(quantity*company_unit_margin_snapshot),0) INTO margin FROM public.order_items
    WHERE order_id=sale.order_id AND binary_eligible_snapshot AND pu_value_snapshot>0
      AND snapshot_source='product-binary-order-v1';
  IF margin < NEW.units::numeric * (5+NEW.levels) THEN
    RAISE EXCEPTION 'Branch sale margin cannot fund Product Binary and Unilevel reserves.' USING ERRCODE='23514';
  END IF;
  NEW.company_margin_snapshot:=margin;
  NEW.created_at:=transaction_timestamp();
  RETURN NEW;
END $$;
CREATE TRIGGER branch_product_sale_funding_validate BEFORE INSERT ON public.branch_product_sale_funding
FOR EACH ROW EXECUTE FUNCTION public.validate_branch_product_sale_funding();
CREATE TRIGGER branch_product_sale_funding_immutable BEFORE UPDATE OR DELETE ON public.branch_product_sale_funding
FOR EACH ROW EXECUTE FUNCTION public.reject_financial_history_change();
CREATE TRIGGER branch_product_sale_funding_no_truncate BEFORE TRUNCATE ON public.branch_product_sale_funding
FOR EACH STATEMENT EXECUTE FUNCTION public.reject_financial_history_change();

-- Extend the exact-source validator, retaining all existing paid/source/item checks.
DO $$
DECLARE definition text; needle text;
BEGIN
  SELECT pg_get_functiondef('public.validate_product_binary_funding_lot_source()'::regprocedure) INTO definition;
  needle:='expected_allocation := LEAST(GREATEST(0, expected_margin), expected_units * 20.00);';
  IF position(needle IN definition)=0 OR position('source_order.seller_role <> ''admin''' IN definition)=0 THEN
    RAISE EXCEPTION 'Unexpected funding source validator; review required.';
  END IF;
  definition:=replace(definition,needle,$patch$
  IF EXISTS (SELECT 1 FROM public.branch_product_sale_funding WHERE order_id=NEW.order_id) THEN
    SELECT binary_amount INTO expected_allocation FROM public.branch_product_sale_funding WHERE order_id=NEW.order_id;
  ELSE
    expected_allocation := LEAST(GREATEST(0, expected_margin), expected_units * 20.00);
  END IF;$patch$);
  definition:=replace(definition,'source_order.seller_role <> ''admin''',
    '(source_order.seller_role <> ''admin'' AND NOT EXISTS (SELECT 1 FROM public.branch_product_sale_funding WHERE order_id=NEW.order_id))');
  definition:=replace(definition,'NEW."snapshot_source" <> ''paid-delivered-admin-order''',
    'NEW."snapshot_source" <> (CASE WHEN source_order.seller_role=''admin'' THEN ''paid-delivered-admin-order'' ELSE ''paid-delivered-branch-order'' END)');
  IF position('paid-delivered-branch-order' IN definition)=0 THEN RAISE EXCEPTION 'Funding source patch incomplete.'; END IF;
  EXECUTE definition;
END $$;

CREATE FUNCTION public.fund_branch_product_sale(event_key uuid, requested_units integer) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE sale record; margin numeric;
BEGIN
  IF requested_units<=0 THEN RETURN 0; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('product-binary-funding'));
  SELECT e.order_id,e.eligible_units,e.total_pu,o.paid_at,o.delivered_at,q.levels INTO STRICT sale
    FROM public.product_binary_order_events e JOIN public.orders o ON o.id=e.order_id
    JOIN public.unilevel_qualified_orders q ON q.settlement_job_id=e.settlement_job_id
    WHERE e.id=event_key;
  INSERT INTO public.branch_product_sale_funding(order_event_id,order_id,units,levels,company_margin_snapshot)
    VALUES(event_key,sale.order_id,requested_units,sale.levels,0) RETURNING company_margin_snapshot INTO margin;
  INSERT INTO public.product_binary_funding_lots(id,order_id,original_amount,remaining_amount,snapshot_source,
    payment_status_snapshot,paid_at_snapshot,delivered_at_snapshot,eligible_units_snapshot,total_pu_snapshot,
    gross_margin_snapshot,snapshot_version,reconciliation_status,allocated_at)
  VALUES(gen_random_uuid(),sale.order_id,requested_units::numeric*5,requested_units::numeric*5,'paid-delivered-branch-order',
    'paid',sale.paid_at,sale.delivered_at,sale.eligible_units,sale.total_pu,margin,'product-binary-order-v1','exact',
    GREATEST(sale.paid_at,sale.delivered_at));
  RETURN requested_units;
END $$;
REVOKE ALL ON FUNCTION public.fund_branch_product_sale(uuid,integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.validate_branch_product_sale_funding() FROM PUBLIC;

-- Consume previously funded units first. Only the remaining Branch units create
-- new company reserve, and only from their actual paid-sale margin.
DO $$
DECLARE definition text;
BEGIN
  SELECT pg_get_functiondef('public.allocate_product_binary_pool_order_funding()'::regprocedure) INTO definition;
  IF position('NEW.funded_units := funded;' IN definition)=0 THEN RAISE EXCEPTION 'Unexpected stock allocator.'; END IF;
  EXECUTE replace(definition,'NEW.funded_units := funded;',$patch$
  IF sale.role='city' AND funded<sale.eligible_units
    AND EXISTS(SELECT 1 FROM public.distributor_profiles WHERE user_id=sale.seller_id AND dist_level::text='branch') THEN
    funded:=funded+public.fund_branch_product_sale(NEW.order_event_id,sale.eligible_units-funded);
  END IF;
  NEW.funded_units := funded;$patch$);
END $$;

-- Keep the existing Unilevel rules and pay its fixed slots from the same sale
-- margin only after the additional slot funding has been proven above.
CREATE OR REPLACE VIEW public.unilevel_order_funding AS
SELECT source.order_event_id,sum(source.funded_units)::integer AS funded_units,sum(source.funded_amount) AS funded_amount
FROM (
  SELECT movement.order_event_id,movement.units AS funded_units,movement.units::numeric*earmark.levels AS funded_amount
  FROM public.product_binary_inventory_reserve_transfers movement
  JOIN public.unilevel_inventory_earmarks earmark USING(source_order_item_id)
  UNION ALL
  SELECT order_event_id,units,unilevel_amount FROM public.branch_product_sale_funding
) source GROUP BY source.order_event_id;
CREATE OR REPLACE VIEW public.unilevel_level_funding AS
SELECT source.order_event_id,source.level,sum(source.funded_amount) AS funded_amount
FROM (
  SELECT movement.order_event_id,slot.level,movement.units::numeric AS funded_amount
  FROM public.product_binary_inventory_reserve_transfers movement
  JOIN public.unilevel_inventory_earmarks earmark USING(source_order_item_id)
  CROSS JOIN LATERAL generate_series(1,earmark.levels) slot(level)
  UNION ALL
  SELECT funding.order_event_id,slot.level,funding.units::numeric
  FROM public.branch_product_sale_funding funding
  CROSS JOIN LATERAL generate_series(1,funding.levels) slot(level)
) source GROUP BY source.order_event_id,source.level;

CREATE FUNCTION public.verify_branch_product_sale_funding_commit() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.product_binary_pool_orders pool
      WHERE pool.order_event_id=NEW.order_event_id AND pool.funded_units=(
        SELECT eligible_units FROM public.product_binary_order_events WHERE id=NEW.order_event_id))
    OR NOT EXISTS(SELECT 1 FROM public.product_binary_funding_lots lot WHERE lot.order_id=NEW.order_id
      AND lot.original_amount=NEW.binary_amount AND lot.snapshot_source='paid-delivered-branch-order') THEN
    RAISE EXCEPTION 'Branch reserve must commit with a fully funded qualified pool order.' USING ERRCODE='23514';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER branch_product_sale_funding_commit AFTER INSERT ON public.branch_product_sale_funding
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.verify_branch_product_sale_funding_commit();
REVOKE ALL ON FUNCTION public.verify_branch_product_sale_funding_commit() FROM PUBLIC;

DO $$
DECLARE definition text;
BEGIN
  SELECT pg_get_functiondef('public.configure_financial_runtime_role(text)'::regprocedure) INTO definition;
  IF position('''product_binary_inventory_reserves'',' IN definition)=0 THEN RAISE EXCEPTION 'Unexpected runtime provisioning function.'; END IF;
  EXECUTE replace(definition,'''product_binary_inventory_reserves'',','''product_binary_inventory_reserves'', ''branch_product_sale_funding'',');
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='hiroma_app_runtime') THEN
    GRANT SELECT ON public.branch_product_sale_funding TO hiroma_app_runtime;
  END IF;
END $$;
