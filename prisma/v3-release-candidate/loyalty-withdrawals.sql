BEGIN;
SET LOCAL lock_timeout='4s';
SET LOCAL search_path=public;
CREATE TABLE v3_withdrawals(
 id uuid PRIMARY KEY,
 user_id text NOT NULL REFERENCES v3_memberships(user_id),
 amount integer NOT NULL CHECK(amount>=100),
 method_id text NOT NULL,
 destination text NOT NULL,
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','processing','paid','rejected')),
 requested_at timestamptz NOT NULL DEFAULT now(),
 reviewer text REFERENCES users(id), claimed_at timestamptz,
 resolved_at timestamptz, note text
);
CREATE UNIQUE INDEX v3_single_open_request ON v3_withdrawals(user_id) WHERE state IN ('pending','processing');
CREATE UNIQUE INDEX v3_unique_transfer ON v3_withdrawals(lower(note)) WHERE state='paid';
REVOKE ALL ON v3_withdrawals FROM PUBLIC,anon,authenticated,service_role,hiroma_app_runtime;
GRANT SELECT ON v3_withdrawals TO hiroma_app_runtime;

-- Preserve lifetime earnings. Only open requests and actual payments consume credits.
CREATE OR REPLACE VIEW v3_member_balances WITH (security_invoker=true) AS
 WITH funds AS (
 SELECT m.user_id,m.verified_bottles,coalesce(c.total,0) earned,
   (m.approved_tier IS NULL AND left(m.user_id,3)='v3_') loyalty,
   coalesce(w.held,0) held,greatest(0,coalesce(c.total,0)-coalesce(w.used,0)) remaining
 FROM v3_memberships m LEFT JOIN (
 SELECT beneficiary,sum(amount) total FROM v3_wallet_entries WHERE bucket IN ('affiliate','override') GROUP BY beneficiary
 ) c ON c.beneficiary=m.user_id LEFT JOIN (
 SELECT user_id,sum(amount) used,sum(amount) FILTER(WHERE state IN ('pending','processing')) held
 FROM v3_withdrawals WHERE state<>'rejected' GROUP BY user_id
 ) w USING(user_id))
 SELECT user_id,verified_bottles,earned,
 held+CASE WHEN loyalty OR verified_bottles>=5 THEN 0 ELSE remaining END pending,
 CASE WHEN loyalty OR verified_bottles>=5 THEN remaining ELSE 0 END available FROM funds;

GRANT SELECT ON v3_member_balances TO hiroma_app_runtime;
CREATE FUNCTION v3_protect_open_destination() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
 SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF EXISTS(SELECT FROM public.v3_withdrawals WHERE method_id=OLD.id AND state IN ('pending','processing')) THEN
   RAISE EXCEPTION 'Resolve the open withdrawal before changing the destination.';
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION v3_protect_open_destination() FROM PUBLIC,anon,authenticated,service_role,hiroma_app_runtime;
CREATE TRIGGER v3_protect_open_destination BEFORE DELETE OR UPDATE OF user_id,type,account_number,account_name,bank_name,is_enabled,status
 ON payment_methods FOR EACH ROW EXECUTE FUNCTION v3_protect_open_destination();

CREATE FUNCTION v3_withdrawal_verified(uid text) RETURNS boolean LANGUAGE sql STABLE
 SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT EXISTS(SELECT FROM public.users u JOIN public.v3_referrals r ON r.user_id=u.id
 JOIN public.v3_member_verification v ON v.user_id=u.id WHERE u.id=uid AND left(u.id,3)='v3_'
 AND u.role='reseller' AND u.status='active' AND NOT u.login_disabled AND r.verified_email=lower(u.email)
 AND v.state='approved' AND v.doc_hash=u.identity_document_hash AND v.doc_type=u.identity_document_type)
$$;

CREATE FUNCTION v3_request_withdrawal(uid text, rid uuid, pesos integer, method text)
 RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE dest text;
BEGIN
 PERFORM 1 FROM public.v3_memberships WHERE user_id=uid AND approved_tier IS NULL FOR UPDATE;
 IF NOT FOUND OR left(uid,3)<>'v3_' THEN RETURN 'ineligible'; END IF;
 IF EXISTS(SELECT FROM public.v3_withdrawals WHERE id=rid AND user_id=uid AND amount=pesos AND method_id=method) THEN RETURN 'replay'; END IF;
 IF NOT public.v3_withdrawal_verified(uid) OR NOT EXISTS(SELECT FROM public.users WHERE id=uid AND two_factor_enabled)
 THEN RETURN 'verify'; END IF;
 IF EXISTS(SELECT FROM public.v3_withdrawals WHERE user_id=uid AND state IN ('pending','processing')) THEN RETURN 'open'; END IF;
 IF pesos<100 OR NOT EXISTS(SELECT FROM public.v3_member_balances WHERE user_id=uid AND available>=pesos) THEN RETURN 'balance'; END IF;
 SELECT concat_ws(' · ',p.type,p.bank_name,p.account_name,p.account_number) INTO dest
 FROM public.payment_methods p JOIN public.users u ON u.id=p.user_id
 WHERE p.id=method AND p.user_id=uid AND p.status='approved' AND p.is_enabled
 AND lower(regexp_replace(trim(p.account_name),'[[:space:]]+',' ','g'))=lower(regexp_replace(trim(u.full_name),'[[:space:]]+',' ','g'))
 AND p.type IN ('gcash','bank_transfer') FOR SHARE OF p,u;
 IF dest IS NULL THEN RETURN 'method'; END IF;
 INSERT INTO public.v3_withdrawals(id,user_id,amount,method_id,destination) VALUES(rid,uid,pesos,method,dest);
 RETURN 'ok';
END $$;

CREATE FUNCTION v3_review_withdrawal(actor text,rid uuid,decision text,detail text)
 RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE w public.v3_withdrawals%ROWTYPE;
BEGIN
 IF NOT EXISTS(SELECT FROM public.users WHERE id=actor AND role='admin' AND status='active' AND NOT login_disabled) THEN RETURN false; END IF;
 SELECT * INTO w FROM public.v3_withdrawals WHERE id=rid FOR UPDATE;
 IF NOT FOUND OR w.user_id=actor OR w.state NOT IN ('pending','processing') THEN RETURN false; END IF;
 IF w.state='processing' AND w.reviewer IS DISTINCT FROM actor THEN RETURN false; END IF;
 IF decision IN ('processing','paid') THEN
   IF NOT public.v3_withdrawal_verified(w.user_id) OR NOT EXISTS(
     SELECT FROM public.payment_methods p WHERE p.id=w.method_id AND p.user_id=w.user_id AND p.status='approved' AND p.is_enabled
     AND concat_ws(' · ',p.type,p.bank_name,p.account_name,p.account_number)=w.destination)
   OR (SELECT earned FROM public.v3_member_balances WHERE user_id=w.user_id) <
     (SELECT sum(amount) FROM public.v3_withdrawals WHERE user_id=w.user_id AND state<>'rejected') THEN RETURN false; END IF;
 END IF;
 IF decision='processing' AND w.state='pending' THEN
   UPDATE public.v3_withdrawals SET state='processing',reviewer=actor,claimed_at=now() WHERE id=rid;
 ELSIF (decision='rejected' OR (decision='paid' AND w.state='processing')) AND length(trim(detail)) BETWEEN 4 AND 120 THEN
   UPDATE public.v3_withdrawals SET state=decision,reviewer=actor,resolved_at=now(),note=trim(detail) WHERE id=rid;
 ELSE RETURN false; END IF;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION v3_request_withdrawal(text,uuid,integer,text),v3_review_withdrawal(text,uuid,text,text),v3_withdrawal_verified(text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION v3_request_withdrawal(text,uuid,integer,text),v3_review_withdrawal(text,uuid,text,text),v3_withdrawal_verified(text) TO hiroma_app_runtime;
COMMIT;
