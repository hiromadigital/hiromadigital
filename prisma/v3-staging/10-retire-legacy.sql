-- Isolated V3 rehearsal ONLY. Never use this blanket freeze for a populated store.
BEGIN;
DO $$ BEGIN
 IF current_database()<>'hiroma_v3_stage' OR to_regclass('public.v3_affiliate_events') IS NULL
 THEN RAISE EXCEPTION 'Requires isolated V3 staging'; END IF;
END $$;
CREATE FUNCTION public.v3_legacy_frozen() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 RAISE EXCEPTION 'Legacy V2 processing retired in this sandbox (%)', TG_TABLE_NAME USING ERRCODE='55000';
END $$;
-- Refuse cutover if any legacy business history needs a migration or settlement.
DO $$ DECLARE t text; populated boolean;
BEGIN
 FOREACH t IN ARRAY ARRAY[
 'orders','pos_transactions','pos_registration_intakes','reseller_profiles',
 'pins','pin_requests','pin_transfers','registration_financials','upgrade_financials',
 'product_binary_settlement_jobs','unilevel_settlement_jobs','product_binary_pool_weeks',
 'product_binary_pool_allocations','product_binary_pool_orders','product_binary_pool_pairs',
 'commissions','member_activation'
 ] LOOP
   IF to_regclass('public.'||t) IS NULL AND t='member_activation' THEN CONTINUE; END IF;
   EXECUTE format('LOCK TABLE public.%I IN ACCESS EXCLUSIVE MODE',t);
   EXECUTE format('SELECT EXISTS (SELECT FROM public.%I)',t) INTO populated;
   IF populated THEN RAISE EXCEPTION 'Reconcile existing records before cutover in %',t; END IF;
   EXECUTE format('CREATE TRIGGER v3_legacy_frozen BEFORE INSERT OR UPDATE OR DELETE ON public.%I FOR EACH STATEMENT EXECUTE FUNCTION public.v3_legacy_frozen()',t);
 END LOOP;
END $$;
COMMIT;
