-- Registration-only controls. Existing economics, earned balances, upgrade
-- obligations and product compensation remain under their original contracts.
BEGIN;
CREATE TABLE public.registration_bonus_policies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  revision bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  direct_referral_enabled boolean NOT NULL,
  package_binary_enabled boolean NOT NULL,
  effective_at timestamptz NOT NULL,
  created_by text NOT NULL REFERENCES public.users(id),
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 10 AND 500),
  created_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
  UNIQUE(effective_at)
);
ALTER TABLE public.registration_financials
  ADD COLUMN bonus_policy_id uuid REFERENCES public.registration_bonus_policies(id),
  ADD COLUMN direct_referral_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN package_binary_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN bonus_policy_evaluated_at timestamptz;
CREATE TABLE public.registration_bonus_retentions (
  registration_financial_id uuid PRIMARY KEY REFERENCES public.registration_financials(id),
  policy_id uuid NOT NULL REFERENCES public.registration_bonus_policies(id),
  direct_amount numeric(12,2) NOT NULL CHECK(direct_amount>=0),
  binary_amount numeric(12,2) NOT NULL CHECK(binary_amount>=0),
  created_at timestamptz NOT NULL DEFAULT transaction_timestamp()
);
REVOKE ALL ON public.registration_bonus_policies, public.registration_bonus_retentions FROM PUBLIC;
REVOKE ALL ON SEQUENCE public.registration_bonus_policies_revision_seq FROM PUBLIC;
DO $$ DECLARE role_name text; BEGIN
  FOR role_name IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated') LOOP
    EXECUTE format('REVOKE ALL ON public.registration_bonus_policies,public.registration_bonus_retentions FROM %I',role_name);
    EXECUTE format('REVOKE ALL ON SEQUENCE public.registration_bonus_policies_revision_seq FROM %I',role_name);
  END LOOP;
END $$;
CREATE TRIGGER registration_bonus_policies_immutable BEFORE UPDATE OR DELETE OR TRUNCATE
  ON public.registration_bonus_policies FOR EACH STATEMENT EXECUTE FUNCTION public.reject_financial_history_change();
CREATE TRIGGER registration_bonus_retentions_immutable BEFORE UPDATE OR DELETE OR TRUNCATE
  ON public.registration_bonus_retentions FOR EACH STATEMENT EXECUTE FUNCTION public.reject_financial_history_change();

CREATE FUNCTION public.validate_registration_bonus_policy() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('registration-bonus-policy'));
  IF NEW.effective_at<transaction_timestamp() OR NEW.created_at<>transaction_timestamp()
    OR NOT EXISTS(SELECT 1 FROM public.users WHERE id=NEW.created_by AND role='admin'
      AND status='active' AND NOT login_disabled AND NOT admin_access_managed) THEN
    RAISE EXCEPTION 'Registration bonus policy requires an active Admin owner and a prospective effective time.' USING ERRCODE='23514';
  END IF;
  IF EXISTS(SELECT 1 FROM public.registration_bonus_policies WHERE effective_at>=NEW.effective_at) THEN
    RAISE EXCEPTION 'Choose an effective time after the latest scheduled policy.' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER registration_bonus_policies_validate BEFORE INSERT ON public.registration_bonus_policies
  FOR EACH ROW EXECUTE FUNCTION public.validate_registration_bonus_policy();
CREATE FUNCTION public.verify_registration_bonus_policy_audit() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.audit_logs WHERE activity_type='registration_bonus_policy_scheduled'
    AND user_id=NEW.created_by AND status='completed' AND metadata->>'policy_id'=NEW.id::text
    AND metadata->>'direct_referral_enabled'=NEW.direct_referral_enabled::text
    AND metadata->>'package_binary_enabled'=NEW.package_binary_enabled::text
    AND (metadata->>'effective_at')::timestamptz=NEW.effective_at) THEN
    RAISE EXCEPTION 'Registration bonus policy must commit with exact owner audit evidence.' USING ERRCODE='23514';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER registration_bonus_policies_audit AFTER INSERT ON public.registration_bonus_policies
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.verify_registration_bonus_policy_audit();

CREATE FUNCTION public.capture_registration_bonus_policy() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE policy record;
BEGIN
  PERFORM pg_advisory_xact_lock_shared(hashtext('registration-bonus-policy'));
  SELECT * INTO policy FROM public.registration_bonus_policies WHERE effective_at<=transaction_timestamp()
    ORDER BY effective_at DESC,revision DESC LIMIT 1;
  -- Database-authored; client-supplied flags or policy IDs are ignored.
  NEW.bonus_policy_id:=policy.id;
  NEW.direct_referral_enabled:=COALESCE(policy.direct_referral_enabled,true);
  NEW.package_binary_enabled:=COALESCE(policy.package_binary_enabled,true);
  NEW.bonus_policy_evaluated_at:=transaction_timestamp();
  RETURN NEW;
END $$;
CREATE TRIGGER registration_financials_capture_bonus_policy BEFORE INSERT ON public.registration_financials
  FOR EACH ROW EXECUTE FUNCTION public.capture_registration_bonus_policy();
CREATE FUNCTION public.record_registration_bonus_retention() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF NEW.bonus_policy_id IS NOT NULL THEN
    INSERT INTO public.registration_bonus_retentions(registration_financial_id,policy_id,direct_amount,binary_amount)
      VALUES(NEW.id,NEW.bonus_policy_id,
        CASE WHEN NEW.direct_referral_enabled THEN 0 ELSE NEW.direct_referral_allocation END,
        CASE WHEN NEW.package_binary_enabled THEN 0 ELSE NEW.binary_commission_allocation END);
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER registration_financials_record_bonus_retention AFTER INSERT ON public.registration_financials
  FOR EACH ROW EXECUTE FUNCTION public.record_registration_bonus_retention();

-- Preserve every legacy validator. Only a sealed OFF registration bypasses
-- mandatory creation of the matching bonus settlement/reserve.
DO $$
DECLARE definition text; item record; marker text;
BEGIN
  FOR item IN SELECT * FROM (VALUES
    ('create_binary_reserve_lot_for_registration','package_binary_enabled'),
    ('require_registration_binary_settlement','package_binary_enabled'),
    ('require_direct_referral_settlement_for_registration','direct_referral_enabled')
  ) AS functions(name,flag) LOOP
    SELECT pg_get_functiondef(to_regprocedure('public.'||item.name||'()')) INTO definition;
    marker:=substring(definition FROM E'BEGIN\\s*\n');
    IF marker IS NULL OR position('NEW.bonus_policy_id' IN definition)>0 THEN
      RAISE EXCEPTION 'Unexpected registration validator: %',item.name;
    END IF;
    EXECUTE replace(definition,marker,marker||format(
      E'  IF NOT NEW.%I THEN RETURN NEW; END IF;\n',item.flag));
  END LOOP;
END $$;

CREATE FUNCTION public.guard_disabled_registration_bonus() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE source_id text; direct_enabled boolean; binary_enabled boolean;
BEGIN
  IF TG_TABLE_NAME='commissions' THEN
    IF NEW.source_event_kind<>'registration' OR NEW.type::text NOT IN ('direct_referral','binary_pairing') THEN RETURN NEW; END IF;
    source_id:=NEW.source_event_id;
  ELSIF TG_TABLE_NAME='binary_settlement_events' THEN
    IF NEW.source_kind<>'registration' THEN RETURN NEW; END IF;
    source_id:=NEW.source_event_id;
  ELSE source_id:=NEW.source_event_id;
  END IF;
  SELECT direct_referral_enabled,package_binary_enabled INTO direct_enabled,binary_enabled
    FROM public.registration_financials WHERE pin_id=source_id;
  IF (TG_TABLE_NAME='direct_referral_settlement_events' AND direct_enabled=false)
    OR (TG_TABLE_NAME='binary_settlement_events' AND binary_enabled=false) THEN
    RAISE EXCEPTION 'This registration bonus is disabled by its immutable policy.' USING ERRCODE='23514';
  END IF;
  IF TG_TABLE_NAME='commissions' THEN
    IF (NEW.type::text='direct_referral' AND direct_enabled=false)
      OR (NEW.type::text='binary_pairing' AND binary_enabled=false) THEN
      RAISE EXCEPTION 'This registration bonus is disabled by its immutable policy.' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER a_registration_bonus_guard BEFORE INSERT ON public.commissions
  FOR EACH ROW EXECUTE FUNCTION public.guard_disabled_registration_bonus();
CREATE TRIGGER a_registration_bonus_guard BEFORE INSERT ON public.binary_settlement_events
  FOR EACH ROW EXECUTE FUNCTION public.guard_disabled_registration_bonus();
CREATE TRIGGER a_registration_bonus_guard BEFORE INSERT ON public.direct_referral_settlement_events
  FOR EACH ROW EXECUTE FUNCTION public.guard_disabled_registration_bonus();

CREATE FUNCTION public.verify_registration_bonus_commit() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF NEW.bonus_policy_id IS NOT NULL AND NOT EXISTS(
    SELECT 1 FROM public.registration_bonus_retentions r WHERE r.registration_financial_id=NEW.id
      AND r.policy_id=NEW.bonus_policy_id
      AND r.direct_amount=CASE WHEN NEW.direct_referral_enabled THEN 0 ELSE NEW.direct_referral_allocation END
      AND r.binary_amount=CASE WHEN NEW.package_binary_enabled THEN 0 ELSE NEW.binary_commission_allocation END) THEN
    RAISE EXCEPTION 'Registration bonus retention evidence is incomplete.' USING ERRCODE='23514';
  END IF;
  IF (NOT NEW.package_binary_enabled AND EXISTS(SELECT 1 FROM public.binary_reserve_lots WHERE registration_financial_id=NEW.id))
    OR (NOT NEW.package_binary_enabled AND EXISTS(SELECT 1 FROM public.binary_settlement_events WHERE source_kind='registration' AND source_event_id=NEW.pin_id))
    OR (NOT NEW.direct_referral_enabled AND EXISTS(SELECT 1 FROM public.direct_referral_settlement_events WHERE registration_financial_id=NEW.id)) THEN
    RAISE EXCEPTION 'Disabled registration bonuses cannot create settlement or reserve obligations.' USING ERRCODE='23514';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER registration_bonus_commit AFTER INSERT ON public.registration_financials
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.verify_registration_bonus_commit();

CREATE TRIGGER registration_bonus_retentions_protected_write BEFORE INSERT ON public.registration_bonus_retentions
  FOR EACH ROW EXECUTE FUNCTION public.require_internal_financial_ledger_write();
REVOKE ALL ON FUNCTION public.validate_registration_bonus_policy(),public.verify_registration_bonus_policy_audit(),
  public.capture_registration_bonus_policy(),public.record_registration_bonus_retention(),
  public.guard_disabled_registration_bonus(),public.verify_registration_bonus_commit() FROM PUBLIC;

-- Runtime provisioning must retain these restrictions on every later release.
DO $$
DECLARE definition text; marker text;
BEGIN
  SELECT pg_get_functiondef('public.configure_financial_runtime_role(text)'::regprocedure) INTO definition;
  marker:='''product_binary_inventory_reserves'',';
  IF position(marker IN definition)=0 THEN RAISE EXCEPTION 'Unexpected runtime provisioning function.'; END IF;
  definition:=replace(definition,marker,marker||' ''registration_bonus_retentions'',');
  marker:='REVOKE ALL ON FUNCTION public.configure_financial_runtime_role(text) FROM PUBLIC;';
  IF position(marker IN definition)=0 THEN RAISE EXCEPTION 'Unexpected runtime provisioning boundary.'; END IF;
  EXECUTE replace(definition,marker,marker||E'\n  EXECUTE format(''REVOKE UPDATE, DELETE, TRUNCATE ON public.registration_bonus_policies FROM %I'',runtime_name);');
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='hiroma_app_runtime') THEN
    REVOKE ALL ON public.registration_bonus_policies,public.registration_bonus_retentions FROM hiroma_app_runtime;
    REVOKE ALL ON SEQUENCE public.registration_bonus_policies_revision_seq FROM hiroma_app_runtime;
    GRANT SELECT,INSERT ON public.registration_bonus_policies TO hiroma_app_runtime;
    GRANT USAGE,SELECT ON SEQUENCE public.registration_bonus_policies_revision_seq TO hiroma_app_runtime;
    GRANT SELECT ON public.registration_bonus_retentions TO hiroma_app_runtime;
  END IF;
END $$;
COMMIT;
