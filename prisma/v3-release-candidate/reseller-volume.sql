BEGIN;
SET LOCAL search_path=public;
SET LOCAL lock_timeout='3s';
-- Only the database owner can record a returning reseller authorization.
ALTER TABLE v3_memberships ADD COLUMN returning_authorization text,
 DROP CONSTRAINT v3_memberships_check,
 ADD CONSTRAINT v3_memberships_check CHECK (
 (returning_authorization IS NULL AND (
 (approved_tier IS NULL AND approved_by IS NULL AND approved_at IS NULL) OR
 (approved_tier IS NOT NULL AND approved_by IS NOT NULL AND approved_by<>user_id AND approved_at IS NOT NULL AND verified_bottles>=5)))
 OR (returning_authorization IS NOT NULL AND length(trim(returning_authorization))>0
 AND approved_tier IS NOT DISTINCT FROM 'reseller' AND approved_by IS NULL AND approved_at IS NOT NULL));
-- A small reseller purchase settles on the existing 219 loyalty funding path.
DO $$
DECLARE fn regprocedure; body text; before_text text; after_text text;
BEGIN
 FOR fn,before_text,after_text IN SELECT * FROM (VALUES
 ('v3_check_submission()'::regprocedure,
 $a$ AND m.verified_bottles>=5 AND NEW.units>=coalesce((SELECT minimum FROM public.v3_reseller_settings FOR SHARE),11)$a$,''),
 ('v3_check_submission()'::regprocedure,
 $a$WHEN tier='reseller' THEN 199$a$,
 $a$WHEN tier='reseller' THEN CASE WHEN NEW.units>=(SELECT minimum FROM public.v3_reseller_settings FOR SHARE) THEN 199 ELSE 219 END$a$),
 ('v3_check_submission()'::regprocedure,'(n<5 AND n+NEW.units>5)','(tier IS NULL AND n<5 AND n+NEW.units>5)'),
 ('v3_post_bottle_order(uuid,text,text,text,integer,numeric,text)'::regprocedure,
 $a$ OR m.verified_bottles<5 OR qty<coalesce((SELECT minimum FROM public.v3_reseller_settings FOR SHARE),11)$a$,
 $a$ OR m.approved_at IS NULL OR m.approved_at>clock_timestamp()$a$),
 ('v3_post_bottle_order(uuid,text,text,text,integer,numeric,text)'::regprocedure,
 'IF m.verified_bottles<5 THEN','IF m.approved_tier IS NULL AND m.verified_bottles<5 THEN'),
 ('v3_post_bottle_order(uuid,text,text,text,integer,numeric,text)'::regprocedure,
 $a$ELSIF m.approved_tier='reseller' THEN$a$,
 $a$ELSIF m.approved_tier='reseller' AND qty>=(SELECT minimum FROM public.v3_reseller_settings FOR SHARE) THEN$a$)
 ) t LOOP
  body:=pg_get_functiondef(fn);
  IF array_length(string_to_array(body,before_text),1) IS DISTINCT FROM 2 THEN RAISE EXCEPTION 'Unexpected definition % %',fn,before_text; END IF;
  EXECUTE replace(body,before_text,after_text);
 END LOOP;
END $$;
COMMIT;
