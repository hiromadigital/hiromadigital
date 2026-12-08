BEGIN;
CREATE TABLE admin_change_requests (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  maker_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  maker_name TEXT NOT NULL,
  client_request_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('product_create','product_update','product_archive','settings_update')),
  target_id TEXT,
  reason TEXT NOT NULL CHECK (length(btrim(reason)) BETWEEN 10 AND 2000),
  before_values JSONB NOT NULL,
  proposed_values JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','cancelled','stale')),
  reviewer_id TEXT REFERENCES users(id) ON DELETE RESTRICT,
  reviewer_name TEXT,
  decision_reason TEXT,
  applied_target_id TEXT,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  decided_at TIMESTAMPTZ(6),
  UNIQUE(owner_id, maker_id, client_request_id),
  CHECK (reviewer_id IS NULL OR reviewer_id <> maker_id),
  CHECK ((action IN ('product_update','product_archive') AND target_id IS NOT NULL) OR (action IN ('product_create','settings_update') AND target_id IS NULL)),
  CHECK ((status='pending' AND reviewer_id IS NULL AND decided_at IS NULL) OR (status<>'pending' AND decided_at IS NOT NULL)),
  CHECK (status NOT IN ('approved','rejected','stale') OR reviewer_id IS NOT NULL),
  CHECK (status<>'rejected' OR length(btrim(decision_reason)) BETWEEN 10 AND 2000)
);
CREATE INDEX admin_change_requests_owner_status_created_idx ON admin_change_requests(owner_id,status,created_at DESC);
CREATE FUNCTION guard_admin_change_request() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP IN ('DELETE','TRUNCATE') THEN RAISE EXCEPTION 'Approval history cannot be deleted'; END IF;
  IF TG_OP='INSERT' THEN
    IF NEW.status<>'pending' OR NEW.reviewer_id IS NOT NULL OR NEW.decided_at IS NOT NULL THEN RAISE EXCEPTION 'New requests must be pending'; END IF;
    RETURN NEW;
  END IF;
  IF ROW(NEW.id,NEW.owner_id,NEW.maker_id,NEW.maker_name,NEW.client_request_id,NEW.action,NEW.target_id,NEW.reason,NEW.before_values,NEW.proposed_values,NEW.created_at)
     IS DISTINCT FROM ROW(OLD.id,OLD.owner_id,OLD.maker_id,OLD.maker_name,OLD.client_request_id,OLD.action,OLD.target_id,OLD.reason,OLD.before_values,OLD.proposed_values,OLD.created_at)
  THEN RAISE EXCEPTION 'Submitted requests are immutable'; END IF;
  IF OLD.status<>'pending' OR NEW.status='pending' THEN RAISE EXCEPTION 'Only pending requests can be decided once'; END IF;
  RETURN NEW;
END; $$;
CREATE TRIGGER admin_change_request_guard BEFORE INSERT OR UPDATE OR DELETE ON admin_change_requests FOR EACH ROW EXECUTE FUNCTION guard_admin_change_request();
CREATE TRIGGER admin_change_request_no_truncate BEFORE TRUNCATE ON admin_change_requests FOR EACH STATEMENT EXECUTE FUNCTION guard_admin_change_request();
-- Approval snapshots contain internal pricing. They are private to the server,
-- never exposed through Supabase's public REST roles.
ALTER TABLE admin_change_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON admin_change_requests FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN
    REVOKE ALL ON admin_change_requests FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN
    REVOKE ALL ON admin_change_requests FROM authenticated;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN
    REVOKE ALL ON admin_change_requests FROM service_role;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='hiroma_app_runtime') THEN
    GRANT SELECT,INSERT,UPDATE ON admin_change_requests TO hiroma_app_runtime;
    REVOKE DELETE,TRUNCATE ON admin_change_requests FROM hiroma_app_runtime;
    CREATE POLICY admin_change_requests_runtime ON admin_change_requests TO hiroma_app_runtime USING (true) WITH CHECK (true);
  END IF;
END; $$;
COMMIT;
