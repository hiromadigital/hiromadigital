BEGIN;
DO $$ BEGIN
 IF current_database()<>'hiroma_v3_stage' THEN RAISE EXCEPTION 'Local only'; END IF;
END $$;
ALTER TABLE public.v3_email_checks
 ADD COLUMN email_key text UNIQUE,
 ADD COLUMN sent_at timestamptz NOT NULL DEFAULT now(),
 ADD COLUMN failures integer NOT NULL DEFAULT 0 CHECK(failures BETWEEN 0 AND 5);
DO $$ BEGIN
 IF EXISTS(SELECT FROM pg_roles WHERE rolname='hiroma_app_runtime') THEN
 GRANT UPDATE(id,sponsor_id,digest,expires_at,sent_at,failures) ON public.v3_email_checks TO hiroma_app_runtime;
 END IF;
END $$;
COMMIT;
