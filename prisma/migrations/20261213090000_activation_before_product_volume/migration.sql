BEGIN;
-- Never silently erase or reuse pre-cutover balances. Review affected accounts first.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.member_activation a
    JOIN public.product_binary_pu_lots l ON l.recipient_user_id=a.user_id
    JOIN public.product_binary_order_events e ON e.id=l.order_event_id
    JOIN public.product_binary_settlement_jobs j ON j.id=e.settlement_job_id
    WHERE l.remaining_pu>0 AND (a.activated_at IS NULL OR a.activated_at>j.qualified_at)
  ) THEN
    RAISE EXCEPTION 'Review pre-activation PU carryover before applying the activation policy.';
  END IF;
END $$;

-- Walk through pending placements. Filter recipients only after building the path.
DO $$
DECLARE d text; expected text:='SELECT a.user_id FROM ancestors a JOIN public.reseller_profiles p ON p.user_id=a.user_id';
BEGIN
  SELECT pg_get_functiondef('public.assert_complete_product_order(uuid)'::regprocedure) INTO d;
  IF strpos(d,expected)=0 THEN RAISE EXCEPTION 'Unexpected matching completeness check'; END IF;
  EXECUTE replace(d,expected,expected||$filter$
    WHERE NOT EXISTS (
      SELECT 1 FROM public.member_activation m
      JOIN public.product_binary_order_events e ON e.id=event_key
      JOIN public.product_binary_settlement_jobs j ON j.id=e.settlement_job_id
      WHERE m.user_id=a.user_id AND (m.activated_at IS NULL OR m.activated_at>j.qualified_at)
    )$filter$);
END $$;

CREATE FUNCTION public.guard_product_volume_activation() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.member_activation m
    JOIN public.product_binary_order_events e ON e.id=NEW.order_event_id
    JOIN public.product_binary_settlement_jobs j ON j.id=e.settlement_job_id
    WHERE m.user_id=NEW.recipient_user_id AND (m.activated_at IS NULL OR m.activated_at>j.qualified_at)
  ) THEN
    RAISE EXCEPTION 'Product volume requires activation before the qualifying sale.' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_product_volume_activation() FROM PUBLIC;
CREATE TRIGGER product_lot_activation BEFORE INSERT ON public.product_binary_pu_lots
FOR EACH ROW EXECUTE FUNCTION public.guard_product_volume_activation();
CREATE TRIGGER product_pair_activation BEFORE INSERT ON public.product_binary_pair_events
FOR EACH ROW EXECUTE FUNCTION public.guard_product_volume_activation();
COMMIT;
