BEGIN;
DO $$ DECLARE t text;
BEGIN
 IF current_database()<>'hiroma_v3_stage' THEN RAISE EXCEPTION 'Wrong database'; END IF;
 FOREACH t IN ARRAY ARRAY['orders','pins','pos_transactions','commissions','product_binary_settlement_jobs','unilevel_settlement_jobs'] LOOP
  BEGIN
   EXECUTE format('INSERT INTO public.%I DEFAULT VALUES',t);
   RAISE EXCEPTION 'Legacy writes allowed on %',t;
  EXCEPTION WHEN SQLSTATE '55000' THEN
   IF SQLERRM NOT LIKE 'Legacy V2 processing retired%' THEN RAISE; END IF;
  END;
  EXECUTE format('SELECT count(*) FROM public.%I',t);
 END LOOP;
END $$;
ROLLBACK;
