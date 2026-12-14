BEGIN;
DO $$
DECLARE obj record; grantee text;
BEGIN
 IF current_database()<>'hiroma_v3_stage' OR to_regclass('public.v3_stock_holds') IS NULL THEN RAISE EXCEPTION 'Local V3 only'; END IF;
 FOR obj IN SELECT relname,relkind FROM pg_class WHERE relnamespace='public'::regnamespace AND left(relname,3)='v3_' AND relkind IN ('r','v') LOOP
  IF obj.relkind='r' THEN EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',obj.relname); END IF;
  EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC',obj.relname);
  FOR grantee IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role') LOOP
   EXECUTE format('REVOKE ALL ON public.%I FROM %I',obj.relname,grantee);
  END LOOP;
 END LOOP;
 FOR obj IN SELECT proname FROM pg_proc WHERE pronamespace='public'::regnamespace AND left(proname,3)='v3_' AND prorettype='trigger'::regtype LOOP
  EXECUTE format('REVOKE EXECUTE ON FUNCTION public.%I() FROM PUBLIC',obj.proname);
  FOR grantee IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role') LOOP
   EXECUTE format('REVOKE EXECUTE ON FUNCTION public.%I() FROM %I',obj.proname,grantee);
  END LOOP;
 END LOOP;
END $$;
COMMIT;
