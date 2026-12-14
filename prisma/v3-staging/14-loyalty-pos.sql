-- Local only. Existing stock and reward triggers own all stock, stamp and reward changes.
BEGIN;
DO $$ BEGIN
 IF current_database()<>'hiroma_v3_stage' OR to_regclass('public.v3_stock_holds') IS NULL
 THEN RAISE EXCEPTION 'Requires the isolated V3 sandbox'; END IF;
END $$;
CREATE TABLE public.v3_pos_sales (
 request_id uuid PRIMARY KEY,
 member_id text NOT NULL,
 owner_id text NOT NULL REFERENCES public.users(id) CHECK(owner_id IN ('preview_sogod','preview_tacloban')),
 proof_hash text UNIQUE NOT NULL CHECK(length(proof_hash)=64),
 verified_after integer NOT NULL CHECK(verified_after>0),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(member_id,request_id) REFERENCES public.v3_preview_receipts(member_id,request_id)
);
ALTER TABLE public.v3_pos_sales ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.v3_pos_sales FROM PUBLIC;
DO $$ DECLARE r text; BEGIN
 FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role','hiroma_app_runtime') LOOP
  EXECUTE format('REVOKE ALL ON public.v3_pos_sales FROM %I',r);
 END LOOP;
END $$;
CREATE TRIGGER v3_pos_immutable BEFORE UPDATE OR DELETE ON public.v3_pos_sales
 FOR EACH ROW EXECUTE FUNCTION public.v3_reject_history_edit();
COMMIT;
