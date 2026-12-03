BEGIN;
ALTER TABLE "users" ADD COLUMN "admin_access_managed" BOOLEAN NOT NULL DEFAULT false;
CREATE TABLE "admin_access_accounts" (
  "user_id" TEXT PRIMARY KEY REFERENCES "users"("id") ON DELETE RESTRICT,
  "owner_id" TEXT NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
  "access_role" TEXT NOT NULL CHECK ("access_role" IN ('maker', 'approver', 'viewer')),
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "admin_access_distinct_owner" CHECK ("user_id" <> "owner_id")
);
CREATE INDEX "admin_access_accounts_owner_id_created_at_idx" ON "admin_access_accounts"("owner_id", "created_at");
-- Managed identities can never become unrestricted owners by deleting their profile.
CREATE FUNCTION "guard_managed_admin_identity"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."admin_access_managed" AND NOT NEW."admin_access_managed" THEN
    RAISE EXCEPTION 'Managed admin identities cannot be promoted to owner';
  END IF;
  RETURN NEW;
END; $$;
CREATE TRIGGER "users_guard_managed_admin_identity" BEFORE UPDATE ON "users"
FOR EACH ROW EXECUTE FUNCTION "guard_managed_admin_identity"();
-- The production app uses a restricted runtime role; new tables are not
-- automatically granted by the historical runtime-role provisioning migration.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hiroma_app_runtime') THEN
    GRANT SELECT, INSERT, UPDATE ON "admin_access_accounts" TO "hiroma_app_runtime";
    REVOKE DELETE, TRUNCATE ON "admin_access_accounts" FROM "hiroma_app_runtime";
  END IF;
END;
$$;
COMMIT;
