BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL search_path=public;
ALTER TABLE v3_referrals ALTER COLUMN verified_email DROP NOT NULL;
GRANT UPDATE(verified_email) ON v3_referrals TO hiroma_app_runtime;
CREATE POLICY confirm_email ON v3_referrals FOR UPDATE TO hiroma_app_runtime
 USING(verified_email IS NULL) WITH CHECK(verified_email IS NOT NULL AND EXISTS(
 SELECT 1 FROM users u WHERE u.id=user_id AND lower(u.email)=verified_email));
CREATE TABLE v3_member_verification(
 user_id text PRIMARY KEY REFERENCES v3_memberships(user_id),
 pending_email text,
 state text NOT NULL DEFAULT 'incomplete' CHECK(state IN ('incomplete','submitted','approved','retry')),
 doc_type text,doc_hash text,proof bytea,submitted_at timestamptz,
 reviewer text REFERENCES users(id), reviewed_at timestamptz,
 CHECK(state<>'submitted' OR (submitted_at IS NOT NULL AND proof IS NOT NULL AND doc_hash IS NOT NULL)),
 CHECK(state<>'approved' OR (reviewer IS NOT NULL AND reviewer<>user_id AND reviewed_at IS NOT NULL AND doc_hash IS NOT NULL)),
 CHECK(proof IS NULL OR (state='submitted' AND octet_length(proof)<=3000000))
);
INSERT INTO v3_member_verification(user_id) SELECT user_id FROM v3_memberships;
CREATE UNIQUE INDEX one_verified_document ON v3_member_verification(doc_hash) WHERE state IN ('submitted','approved');
ALTER TABLE v3_member_verification ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON v3_member_verification FROM PUBLIC,anon,authenticated,service_role,hiroma_app_runtime;
GRANT SELECT,INSERT(user_id,pending_email),UPDATE(pending_email,state,doc_type,doc_hash,proof,submitted_at,reviewer,reviewed_at)
 ON v3_member_verification TO hiroma_app_runtime;
CREATE POLICY manage_verification ON v3_member_verification TO hiroma_app_runtime USING(true) WITH CHECK(true);

-- Keep the existing person registry. Only new V3 members can defer their first ID.
DO $patch$
DECLARE body text;
BEGIN
 SELECT replace(pg_get_functiondef(oid),chr(13),'') INTO STRICT body FROM pg_proc
 WHERE pronamespace='public'::regnamespace AND proname='enforce_lifetime_person_accounts';
 IF strpos(body,'OR member.identity_document_hash IS NULL OR')=0 OR strpos(body,'INSERT INTO person_account_documents(')=0
 THEN RAISE EXCEPTION 'Unexpected identity trigger'; END IF;
 body:=replace(body,'OR member.identity_document_hash IS NULL OR','OR (member.identity_document_hash IS NULL AND NOT (
   left(member.id,3)=''v3_'' AND EXISTS(SELECT 1 FROM public.v3_member_verification v WHERE v.user_id=member.id AND v.state<>''approved'')
   AND (TG_OP=''INSERT'' OR OLD.identity_document_hash IS NULL))) OR');
 EXECUTE replace(body,'INSERT INTO person_account_documents(','IF member.identity_document_hash IS NULL THEN RETURN NULL; END IF;
 INSERT INTO person_account_documents(');
END $patch$;

CREATE FUNCTION v3_require_verification() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
 SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF left(NEW.user_id,3)='v3_' AND NOT EXISTS(
   SELECT FROM v3_member_verification v JOIN users u ON u.id=v.user_id JOIN v3_referrals r ON r.user_id=u.id
   WHERE v.user_id=NEW.user_id AND v.state='approved' AND v.doc_hash=u.identity_document_hash
   AND v.doc_type=u.identity_document_type AND r.verified_email=lower(u.email)
   AND u.status='active' AND NOT u.login_disabled
 ) THEN RAISE EXCEPTION 'KYC and verified email required before payout'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION v3_require_verification() FROM PUBLIC;
CREATE TRIGGER check_v3_payout BEFORE INSERT OR UPDATE OF user_id,status ON payouts
 FOR EACH ROW EXECUTE FUNCTION v3_require_verification();
COMMIT;
