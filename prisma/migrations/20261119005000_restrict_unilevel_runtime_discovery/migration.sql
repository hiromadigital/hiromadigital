BEGIN;

-- Supabase's default grants can expose existing functions to its API roles.
-- The following migration discovers application runtimes from this queue's
-- explicit EXECUTE grants. Platform API roles are not application runtimes:
-- service_role deliberately has BYPASSRLS and must never be provisioned as one.
-- Hiroma calls this financial entry point through its restricted PostgreSQL
-- application role, not through anonymous/authenticated Supabase RPC clients.
DO $permissions$
DECLARE api_role text;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
      EXECUTE format(
        'REVOKE EXECUTE ON FUNCTION public.queue_product_binary_pool_order(uuid,timestamptz,integer) FROM %I',
        api_role
      );
    END IF;
  END LOOP;
END;
$permissions$;

COMMIT;
