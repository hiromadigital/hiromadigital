BEGIN;
SET LOCAL lock_timeout='4s';
CREATE OR REPLACE FUNCTION public.v3_admin_downgrade_reseller(
  actor text, target_member text, target_username text, expected_count integer, approval_stamp text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE previous record;
BEGIN
 PERFORM 1 FROM public.users a WHERE a.id=actor AND a.role='admin' AND a.status='active'
    AND NOT a.login_disabled AND NOT a.admin_access_managed AND a.two_factor_enabled
    AND a.two_factor_pin_hash IS NOT NULL FOR SHARE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT u.id,m.approved_by,m.approved_at,m.returning_authorization INTO previous
 FROM public.users u JOIN public.v3_memberships m ON m.user_id=u.id
 WHERE u.member_id=target_member AND u.username=target_username AND left(u.id,3)='v3_'
   AND u.role='reseller' AND u.status='active' AND NOT u.login_disabled
   AND m.approved_tier='reseller' AND m.approved_at<=now() AND m.verified_bottles=expected_count
   AND extract(epoch from m.approved_at)::text=approval_stamp
   AND EXISTS(SELECT FROM public.v3_referrals r WHERE r.user_id=u.id)
 FOR UPDATE OF u,m;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF EXISTS(SELECT FROM public.v3_sale_submissions s WHERE s.buyer_id=previous.id AND s.approved IS NULL)
    OR EXISTS(SELECT FROM public.orders o WHERE o.buyer_id=previous.id AND o.status NOT IN ('delivered','cancelled'))
 THEN RETURN NULL; END IF;
 UPDATE public.v3_memberships SET approved_tier=NULL,approved_by=NULL,approved_at=NULL,returning_authorization=NULL
 WHERE user_id=previous.id AND approved_tier='reseller';
 IF NOT FOUND THEN RETURN NULL; END IF;
 RETURN to_jsonb(previous);
END $$;
REVOKE ALL ON FUNCTION public.v3_admin_downgrade_reseller(text,text,text,integer,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.v3_admin_downgrade_reseller(text,text,text,integer,text) TO hiroma_app_runtime;
COMMIT;
