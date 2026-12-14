BEGIN;
-- Fixed depth for new funding. Existing lots keep their original depth and rate.
UPDATE public.system_settings SET value='5' WHERE key='unilevel_levels' AND value<>'5';
ALTER TABLE public.system_settings ADD CONSTRAINT team_sales_fixed_depth
  CHECK (key <> 'unilevel_levels' OR value IS NOT DISTINCT FROM '5');
CREATE OR REPLACE FUNCTION public.unilevel_level_count() RETURNS integer
LANGUAGE sql STABLE SET search_path=pg_catalog,public,pg_temp AS $$ SELECT 5 $$;

-- Snapshot Branch policy at paid delivery, even when settlement is retried later.
ALTER TABLE public.unilevel_qualified_orders ADD COLUMN pesos_per_level smallint NOT NULL DEFAULT 1
  CHECK(pesos_per_level IN (1,2));
ALTER TABLE public.unilevel_qualified_orders ALTER COLUMN pesos_per_level SET DEFAULT 2;

ALTER TABLE public.unilevel_inventory_earmarks ADD COLUMN pesos_per_level smallint NOT NULL DEFAULT 1;
ALTER TABLE public.unilevel_inventory_earmarks ALTER COLUMN amount DROP EXPRESSION;
ALTER TABLE public.unilevel_inventory_earmarks ALTER COLUMN pesos_per_level SET DEFAULT 2,
  ADD CONSTRAINT team_sales_inventory_rate CHECK(pesos_per_level=1 OR (pesos_per_level=2 AND levels=5)),
  ADD CONSTRAINT team_sales_inventory_amount CHECK(amount IS NOT NULL AND amount=funded_units::numeric*levels*pesos_per_level);
CREATE OR REPLACE FUNCTION public.earmark_unilevel_stock() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  INSERT INTO public.unilevel_inventory_earmarks(source_order_item_id,funded_units,levels,pesos_per_level,amount)
  VALUES(NEW.source_order_item_id,NEW.funded_units,5,2,NEW.funded_units::numeric*10);
  RETURN NEW;
END $$;

ALTER TABLE public.branch_product_sale_funding ADD COLUMN pesos_per_level smallint NOT NULL DEFAULT 1;
ALTER TABLE public.branch_product_sale_funding ALTER COLUMN unilevel_amount DROP EXPRESSION;
ALTER TABLE public.branch_product_sale_funding ALTER COLUMN pesos_per_level SET DEFAULT 2,
  ADD CONSTRAINT team_sales_branch_rate CHECK(pesos_per_level=1 OR (pesos_per_level=2 AND levels=5)),
  ADD CONSTRAINT team_sales_branch_amount CHECK(unilevel_amount IS NOT NULL AND unilevel_amount=units::numeric*levels*pesos_per_level
    AND company_margin_snapshot>=binary_amount+unilevel_amount);

CREATE OR REPLACE VIEW public.unilevel_order_funding AS
SELECT source.order_event_id,sum(source.funded_units)::integer AS funded_units,sum(source.funded_amount) AS funded_amount
FROM (
  SELECT movement.order_event_id,movement.units AS funded_units,movement.units::numeric*earmark.pesos_per_level*earmark.levels AS funded_amount
  FROM public.product_binary_inventory_reserve_transfers movement
  JOIN public.unilevel_inventory_earmarks earmark USING(source_order_item_id)
  UNION ALL
  SELECT order_event_id,units,unilevel_amount FROM public.branch_product_sale_funding
) source GROUP BY source.order_event_id;
CREATE OR REPLACE VIEW public.unilevel_level_funding AS
SELECT source.order_event_id,source.level,sum(source.funded_amount) AS funded_amount
FROM (
  SELECT movement.order_event_id,slot.level,movement.units::numeric*earmark.pesos_per_level AS funded_amount
  FROM public.product_binary_inventory_reserve_transfers movement
  JOIN public.unilevel_inventory_earmarks earmark USING(source_order_item_id)
  CROSS JOIN LATERAL generate_series(1,earmark.levels) slot(level)
  UNION ALL
  SELECT funding.order_event_id,slot.level,funding.units::numeric*funding.pesos_per_level
  FROM public.branch_product_sale_funding funding
  CROSS JOIN LATERAL generate_series(1,funding.levels) slot(level)
) source GROUP BY source.order_event_id,source.level;


-- Keep existing source locks, immutable history, entitlement checks and runtime grants.
-- Abort the entire migration on unexpected function definitions.
DO $$
DECLARE d text; needle text;
BEGIN
  SELECT pg_get_functiondef('public.earmark_product_binary_inventory_funding()'::regprocedure) INTO d;
  needle:='IF NEW.remaining_amount < NEW.eligible_units_snapshot::numeric * 5 THEN';
  IF strpos(d,needle)=0 THEN RAISE EXCEPTION 'Unknown City funding policy'; END IF;
  EXECUTE replace(d,needle,$patch$
    IF NEW.gross_margin_snapshot IS NULL OR NEW.original_amount IS NULL OR
       NEW.gross_margin_snapshot-NEW.original_amount < NEW.eligible_units_snapshot::numeric*10 THEN
      RAISE EXCEPTION 'City stock margin cannot fund Team Sales after Product Binary allocation.' USING ERRCODE='23514';
    END IF;
  $patch$||needle);

  SELECT pg_get_functiondef('public.validate_branch_product_sale_funding()'::regprocedure) INTO d;
  needle:='IF margin < NEW.units::numeric * (5+NEW.levels) THEN';
  IF strpos(d,needle)=0 THEN RAISE EXCEPTION 'Unknown Branch funding policy'; END IF;
  EXECUTE replace(d,needle,$patch$
    SELECT q.pesos_per_level INTO STRICT NEW.pesos_per_level FROM public.unilevel_qualified_orders q
      WHERE q.settlement_job_id=sale.settlement_job_id;
    IF NEW.pesos_per_level=2 THEN NEW.levels:=5; END IF;
    NEW.unilevel_amount:=NEW.units::numeric*NEW.levels*NEW.pesos_per_level;
    IF margin < NEW.units::numeric*5+NEW.unilevel_amount THEN$patch$);

  SELECT pg_get_functiondef('public.settle_funded_unilevel_order(uuid)'::regprocedure) INTO d;
  needle:='share:=LEAST(source_event.eligible_units::numeric,share);';
  IF strpos(d,needle)=0 THEN RAISE EXCEPTION 'Unknown settlement cap'; END IF;
  EXECUTE replace(d,needle,$patch$
    IF share>source_event.eligible_units::numeric*2 THEN
      RAISE EXCEPTION 'Excess Team Sales funding' USING ERRCODE='23514';
    END IF;$patch$);

  SELECT pg_get_functiondef(oid) INTO STRICT d FROM pg_proc
    WHERE pronamespace='public'::regnamespace AND proname='apply_wallet_ledger_entry';
  needle:='LEAST(allocation.bottle_count::numeric,COALESCE((SELECT level_funding.funded_amount';
  IF strpos(d,needle)=0 THEN RAISE EXCEPTION 'Unknown wallet entitlement cap'; END IF;
  EXECUTE replace(d,needle,'LEAST(allocation.bottle_count::numeric*2,COALESCE((SELECT level_funding.funded_amount');
END $$;
COMMIT;
