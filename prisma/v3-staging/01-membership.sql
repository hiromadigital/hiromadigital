-- Isolated staging only. Outside the V2 migration chain until reconciliation.
BEGIN;
CREATE TABLE public.v3_memberships (
  user_id text PRIMARY KEY REFERENCES public.users(id),
  verified_bottles integer NOT NULL DEFAULT 0 CHECK (verified_bottles >= 0),
  approved_tier text CHECK (approved_tier IN ('reseller','dealer')),
  approved_by text REFERENCES public.users(id),
  approved_at timestamptz,
  CHECK ((approved_tier IS NULL AND approved_by IS NULL AND approved_at IS NULL)
      OR (approved_tier IS NOT NULL AND approved_by IS NOT NULL AND approved_by <> user_id
          AND approved_at IS NOT NULL AND verified_bottles >= 5))
);
CREATE TABLE public.v3_price_drafts (
  product_id text NOT NULL REFERENCES public.products(id),
  revision integer NOT NULL CHECK (revision > 0),
  retail integer NOT NULL, loyalty integer NOT NULL, reseller integer NOT NULL,
  dealer integer NOT NULL, city integer NOT NULL, cost integer NOT NULL,
  created_by text NOT NULL REFERENCES public.users(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (product_id,revision),
  CHECK (1000000 >= retail AND retail > loyalty AND loyalty > reseller AND
    reseller > dealer AND dealer > city AND city > cost AND cost > 0)
);
ALTER TABLE public.v3_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.v3_price_drafts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.v3_memberships, public.v3_price_drafts FROM PUBLIC;
DO $$
DECLARE r text;
BEGIN
  FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role','hiroma_app_runtime')
  LOOP
    EXECUTE format('REVOKE ALL ON public.v3_memberships, public.v3_price_drafts FROM %I',r);
  END LOOP;
  IF EXISTS (SELECT FROM pg_roles WHERE rolname='hiroma_app_runtime') THEN
    GRANT SELECT ON public.v3_memberships TO hiroma_app_runtime;
    GRANT SELECT, INSERT ON public.v3_price_drafts TO hiroma_app_runtime;
    CREATE POLICY member_read ON public.v3_memberships FOR SELECT TO hiroma_app_runtime USING (true);
    CREATE POLICY draft_read ON public.v3_price_drafts FOR SELECT TO hiroma_app_runtime USING (true);
    CREATE POLICY draft_insert ON public.v3_price_drafts FOR INSERT TO hiroma_app_runtime WITH CHECK (true);
  END IF;
END $$;
COMMIT;
