-- Candidate for a registration-only release based on main. Review before deployment.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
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
ALTER TABLE public.v3_memberships ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.v3_memberships FROM PUBLIC;
CREATE TABLE public.v3_referrals (
  user_id text PRIMARY KEY REFERENCES public.v3_memberships(user_id),
  sponsor_id text NOT NULL REFERENCES public.users(id),
  verified_email text NOT NULL UNIQUE,
  mobile text NOT NULL UNIQUE,
  verified_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (user_id <> sponsor_id AND verified_email = lower(trim(verified_email))),
  CHECK (mobile ~ '^09[0-9]{9}$')
);
CREATE INDEX v3_sponsor_lookup ON public.v3_referrals(sponsor_id);
CREATE TABLE public.v3_email_checks (
  id text PRIMARY KEY, sponsor_id text NOT NULL REFERENCES public.users(id),
  digest text NOT NULL, expires_at timestamptz NOT NULL, used_at timestamptz
);
ALTER TABLE public.v3_email_checks
 ADD COLUMN email_key text UNIQUE,
 ADD COLUMN sent_at timestamptz NOT NULL DEFAULT now(),
 ADD COLUMN failures integer NOT NULL DEFAULT 0 CHECK(failures BETWEEN 0 AND 5);
CREATE INDEX v3_email_expiry ON public.v3_email_checks(expires_at);
ALTER TABLE public.v3_email_checks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.v3_referrals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.v3_referrals, public.v3_email_checks FROM PUBLIC;
DO $$
DECLARE r text;
BEGIN
  FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role','hiroma_app_runtime')
  LOOP
    EXECUTE format('REVOKE ALL ON public.v3_memberships,public.v3_referrals,public.v3_email_checks FROM %I',r);
  END LOOP;
  IF EXISTS (SELECT FROM pg_roles WHERE rolname='hiroma_app_runtime') THEN
    CREATE POLICY member_read ON public.v3_memberships FOR SELECT TO hiroma_app_runtime USING (true);
    GRANT SELECT, INSERT(user_id) ON public.v3_memberships TO hiroma_app_runtime;
    CREATE POLICY register_member ON public.v3_memberships FOR INSERT TO hiroma_app_runtime
      WITH CHECK (verified_bottles=0 AND approved_tier IS NULL);
    GRANT SELECT, INSERT(user_id,sponsor_id,verified_email,mobile) ON public.v3_referrals TO hiroma_app_runtime;
    CREATE POLICY referral_read ON public.v3_referrals FOR SELECT TO hiroma_app_runtime USING (true);
    CREATE POLICY referral_add ON public.v3_referrals FOR INSERT TO hiroma_app_runtime WITH CHECK (true);
    GRANT SELECT,INSERT,UPDATE(used_at,id,sponsor_id,digest,expires_at,sent_at,failures),DELETE ON public.v3_email_checks TO hiroma_app_runtime;
    CREATE POLICY email_checks ON public.v3_email_checks TO hiroma_app_runtime USING (true);
  END IF;
END $$;
COMMIT;
