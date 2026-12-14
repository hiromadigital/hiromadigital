-- Local simulation only. Only a staging operator can attest a sample order.
BEGIN;
DO $$ BEGIN
 IF current_database() <> 'hiroma_v3_stage' THEN RAISE EXCEPTION 'Local preview only'; END IF;
END $$;
CREATE TABLE public.v3_preview_receipts (
 member_id text NOT NULL REFERENCES public.v3_referrals(user_id),
 request_id uuid NOT NULL,
 paid_at timestamptz NOT NULL,
 completed_at timestamptz NOT NULL,
 reversed_at timestamptz,
 rate integer NOT NULL DEFAULT 50 CHECK(rate=50),
 PRIMARY KEY(member_id,request_id),
 FOREIGN KEY(member_id,request_id) REFERENCES public.v3_preview_orders(member_id,request_id),
 CHECK(reversed_at IS NULL OR reversed_at >= greatest(paid_at,completed_at))
);
ALTER TABLE public.v3_preview_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.v3_preview_receipts FROM PUBLIC;
DO $$ BEGIN
 IF EXISTS(SELECT FROM pg_roles WHERE rolname='hiroma_app_runtime') THEN
 REVOKE ALL ON public.v3_preview_receipts FROM hiroma_app_runtime;
 GRANT SELECT ON public.v3_preview_receipts TO hiroma_app_runtime;
 CREATE POLICY preview_read ON public.v3_preview_receipts FOR SELECT TO hiroma_app_runtime USING (true);
 END IF;
END $$;
COMMIT;
