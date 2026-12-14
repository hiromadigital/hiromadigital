BEGIN;
DO $$ BEGIN
 IF current_database() <> 'hiroma_v3_stage' THEN RAISE EXCEPTION 'Local preview only'; END IF;
END $$;
ALTER TABLE v3_preview_orders ADD COLUMN product_id text REFERENCES products(id);
CREATE TABLE v3_preview_proofs (
 member_id text NOT NULL,
 request_id uuid NOT NULL,
 reference text NOT NULL UNIQUE,
 paid_at timestamptz NOT NULL,
 submitted_at timestamptz NOT NULL DEFAULT now(),
 screenshot bytea NOT NULL CHECK(octet_length(screenshot) BETWEEN 1 AND 5242880),
 digest text NOT NULL UNIQUE,
 PRIMARY KEY(member_id,request_id),
 FOREIGN KEY(member_id,request_id) REFERENCES v3_preview_orders(member_id,request_id),
 CHECK(paid_at<=submitted_at)
);
ALTER TABLE v3_preview_proofs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON v3_preview_proofs FROM PUBLIC;
DO $$ BEGIN
 IF EXISTS(SELECT FROM pg_roles WHERE rolname='hiroma_app_runtime') THEN
 GRANT SELECT(member_id,request_id,paid_at),INSERT ON v3_preview_proofs TO hiroma_app_runtime;
 CREATE POLICY proof_read ON v3_preview_proofs FOR SELECT TO hiroma_app_runtime USING (true);
 CREATE POLICY proof_submit ON v3_preview_proofs FOR INSERT TO hiroma_app_runtime WITH CHECK (true);
 END IF;
END $$;
COMMIT;
