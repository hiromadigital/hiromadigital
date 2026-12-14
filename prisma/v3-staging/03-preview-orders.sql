BEGIN;
DO $$ BEGIN
 IF current_database() <> 'hiroma_v3_stage' THEN RAISE EXCEPTION 'Local preview only'; END IF;
END $$;
CREATE TABLE public.v3_preview_orders (
 member_id text NOT NULL REFERENCES public.v3_memberships(user_id),
 request_id uuid NOT NULL,
 scent text NOT NULL,
 quantity integer NOT NULL CHECK(quantity BETWEEN 1 AND 10),
 outlet text NOT NULL,
 unit_price integer NOT NULL CHECK(unit_price>0),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(member_id, request_id)
);
ALTER TABLE public.v3_preview_orders ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.v3_preview_orders FROM PUBLIC;
DO $$ BEGIN
 IF EXISTS(SELECT FROM pg_roles WHERE rolname='hiroma_app_runtime') THEN
 GRANT SELECT, INSERT ON public.v3_preview_orders TO hiroma_app_runtime;
 CREATE POLICY preview_read ON public.v3_preview_orders FOR SELECT TO hiroma_app_runtime USING (true);
 CREATE POLICY preview_add ON public.v3_preview_orders FOR INSERT TO hiroma_app_runtime WITH CHECK (true);
 END IF;
END $$;
COMMIT;
