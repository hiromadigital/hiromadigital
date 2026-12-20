BEGIN;
SET LOCAL lock_timeout='4s';
SET LOCAL search_path=pg_catalog,public;
ALTER TABLE public.v3_memberships DROP CONSTRAINT v3_memberships_check,
 ADD CONSTRAINT v3_memberships_check CHECK (
 (returning_authorization IS NULL AND (
 (approved_tier IS NULL AND approved_by IS NULL AND approved_at IS NULL) OR
 (approved_tier IS NOT NULL AND approved_by IS NOT NULL AND approved_by<>user_id AND approved_at IS NOT NULL
  AND (approved_tier='reseller' OR verified_bottles>=5))))
 OR (returning_authorization IS NOT NULL AND length(trim(returning_authorization))>0
 AND approved_tier IS NOT DISTINCT FROM 'reseller' AND approved_by IS NULL AND approved_at IS NOT NULL));

CREATE OR REPLACE FUNCTION public.v3_admin_upgrade_reseller(actor text, target_member text, target_username text, expected_count integer)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE target text;
BEGIN
 PERFORM 1 FROM public.users a WHERE a.id=actor AND a.role='admin' AND a.status='active'
    AND NOT a.login_disabled AND NOT a.admin_access_managed AND a.two_factor_enabled
    AND a.two_factor_pin_hash IS NOT NULL FOR SHARE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT u.id INTO target FROM public.users u JOIN public.v3_memberships m ON m.user_id=u.id
 WHERE u.member_id=target_member AND u.username=target_username AND left(u.id,3)='v3_'
   AND u.role='reseller' AND u.status='active' AND NOT u.login_disabled
   AND m.approved_tier IS NULL AND m.verified_bottles=expected_count
   AND EXISTS(SELECT FROM public.v3_referrals r WHERE r.user_id=u.id)
 FOR UPDATE OF u,m;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF EXISTS(SELECT FROM public.v3_sale_submissions s WHERE s.buyer_id=target AND s.approved IS NULL)
 THEN RETURN NULL; END IF;
 UPDATE public.v3_memberships SET approved_tier='reseller',approved_by=actor,approved_at=clock_timestamp()
 WHERE user_id=target AND approved_tier IS NULL;
 IF NOT FOUND THEN RETURN NULL; END IF;
 RETURN target;
END $$;
REVOKE ALL ON FUNCTION public.v3_admin_upgrade_reseller(text,text,text,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.v3_admin_upgrade_reseller(text,text,text,integer) TO hiroma_app_runtime;
COMMIT;
