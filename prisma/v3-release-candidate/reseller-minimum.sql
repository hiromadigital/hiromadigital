BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL search_path=public;
CREATE TABLE v3_reseller_settings(
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 minimum integer NOT NULL DEFAULT 3 CHECK(minimum BETWEEN 1 AND 10),
 updated_by text REFERENCES users(id),updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO v3_reseller_settings DEFAULT VALUES;
ALTER TABLE v3_reseller_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON v3_reseller_settings FROM PUBLIC,anon,authenticated,service_role,hiroma_app_runtime;
GRANT SELECT,UPDATE(minimum,updated_by,updated_at) ON v3_reseller_settings TO hiroma_app_runtime;
CREATE POLICY minimum_read ON v3_reseller_settings FOR SELECT TO hiroma_app_runtime USING(true);
CREATE POLICY minimum_edit ON v3_reseller_settings FOR UPDATE TO hiroma_app_runtime USING(true)
 WITH CHECK(EXISTS(SELECT FROM users WHERE id=updated_by AND role='admin' AND status='active' AND NOT login_disabled));
-- The existing triggers still require five verified purchases for tier eligibility.
DO $$
DECLARE fn regprocedure; old_text text; body text;
BEGIN
 FOR fn,old_text IN SELECT * FROM (VALUES
 ('v3_check_submission()'::regprocedure,'NEW.units>=5'),
 ('v3_post_bottle_order(uuid,text,text,text,integer,numeric,text)'::regprocedure,'qty<5')) t LOOP
  body:=pg_get_functiondef(fn);
  IF array_length(string_to_array(body,old_text),1) IS DISTINCT FROM 2 THEN RAISE EXCEPTION 'Unexpected definition %',fn; END IF;
  EXECUTE replace(body,old_text,left(old_text,-1)||'coalesce((SELECT minimum FROM public.v3_reseller_settings FOR SHARE),11)');
 END LOOP;
END $$;
ALTER TABLE v3_sale_submissions DROP CONSTRAINT v3_sale_submissions_price_check,
 ADD CONSTRAINT v3_sale_submissions_price_check CHECK(price IN (249,219,199));
COMMIT;
