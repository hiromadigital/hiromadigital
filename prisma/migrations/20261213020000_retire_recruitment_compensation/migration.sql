-- Apply only with the matching application under approved maintenance.
-- No earned commission, wallet, issued PIN, package history or tree is deleted.
BEGIN;
SELECT pg_advisory_xact_lock(hashtext('registration-bonus-policy'));
SELECT pg_advisory_xact_lock(hashtext('product_binary_pu_per_leg'));
CREATE TABLE public.compensation_retirements (
  version text PRIMARY KEY CHECK(version='product-only-registration-v1'),
  effective_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
  registration_package_id text NOT NULL REFERENCES public.packages(id),
  applied_by_role text NOT NULL DEFAULT session_user,
  applied_at timestamptz NOT NULL DEFAULT transaction_timestamp()
);
INSERT INTO public.compensation_retirements(version,registration_package_id)
SELECT 'product-only-registration-v1',id FROM public.packages WHERE lower(btrim(name))='starter';
DO $$ BEGIN
  IF (SELECT count(*) FROM public.compensation_retirements)<>1 THEN
    RAISE EXCEPTION 'Exactly one existing Starter package is required for retirement.';
  END IF;
  IF EXISTS(SELECT 1 FROM public.products WHERE binary_eligible AND pu_value<>1) THEN
    RAISE EXCEPTION 'Review eligible products before cutover: every qualifying bottle must carry exactly 1 PU.';
  END IF;
END $$;
INSERT INTO public.audit_logs(id,activity_type,category,description,metadata,risk_level,status)
SELECT gen_random_uuid(),'recruitment_compensation_retired','commission',
  'Approved schema release retired registration recruitment bonuses and package upgrades; product matching is 1 PU per leg.',
  jsonb_build_object('retirement_version',version,'effective_at',effective_at,'registration_package_id',registration_package_id,'applied_by_role',applied_by_role,'product_binary_pu_per_leg',1),
  'high','completed' FROM public.compensation_retirements;
CREATE TRIGGER compensation_retirement_immutable BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE
  ON public.compensation_retirements FOR EACH STATEMENT EXECUTE FUNCTION public.reject_financial_history_change();
REVOKE ALL ON public.compensation_retirements FROM PUBLIC;
DO $$ DECLARE role_name text; BEGIN
  FOR role_name IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated') LOOP
    EXECUTE format('REVOKE ALL ON public.compensation_retirements FROM %I',role_name);
  END LOOP;
END $$;
ALTER TABLE public.registration_financials ADD COLUMN compensation_retirement_version text REFERENCES public.compensation_retirements(version);
ALTER TABLE public.registration_bonus_retentions ALTER COLUMN policy_id DROP NOT NULL;
ALTER TABLE public.registration_bonus_retentions ADD COLUMN retirement_version text REFERENCES public.compensation_retirements(version);
ALTER TABLE public.registration_bonus_retentions ADD CONSTRAINT bonus_retention_one_policy
  CHECK ((policy_id IS NOT NULL)::int+(retirement_version IS NOT NULL)::int=1);

CREATE OR REPLACE FUNCTION public.capture_registration_bonus_policy() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE policy record; retirement record;
BEGIN
  PERFORM pg_advisory_xact_lock_shared(hashtext('registration-bonus-policy'));
  SELECT * INTO retirement FROM public.compensation_retirements WHERE effective_at<=transaction_timestamp();
  NEW.compensation_retirement_version:=retirement.version;
  NEW.bonus_policy_evaluated_at:=transaction_timestamp();
  IF retirement.version IS NOT NULL THEN
    NEW.bonus_policy_id:=NULL;
    NEW.direct_referral_enabled:=false;
    NEW.package_binary_enabled:=false;
    RETURN NEW;
  END IF;
  SELECT * INTO policy FROM public.registration_bonus_policies WHERE effective_at<=transaction_timestamp()
    ORDER BY effective_at DESC,revision DESC LIMIT 1;
  NEW.bonus_policy_id:=policy.id;
  NEW.direct_referral_enabled:=COALESCE(policy.direct_referral_enabled,true);
  NEW.package_binary_enabled:=COALESCE(policy.package_binary_enabled,true);
  RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION public.record_registration_bonus_retention() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF NEW.bonus_policy_id IS NOT NULL OR NEW.compensation_retirement_version IS NOT NULL THEN
    INSERT INTO public.registration_bonus_retentions(registration_financial_id,policy_id,retirement_version,direct_amount,binary_amount)
    VALUES(NEW.id,NEW.bonus_policy_id,NEW.compensation_retirement_version,
      CASE WHEN NEW.direct_referral_enabled THEN 0 ELSE NEW.direct_referral_allocation END,
      CASE WHEN NEW.package_binary_enabled THEN 0 ELSE NEW.binary_commission_allocation END);
  END IF;
  RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION public.verify_registration_bonus_commit() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF (NEW.bonus_policy_id IS NOT NULL OR NEW.compensation_retirement_version IS NOT NULL) AND NOT EXISTS(
    SELECT 1 FROM public.registration_bonus_retentions r WHERE r.registration_financial_id=NEW.id
      AND r.policy_id IS NOT DISTINCT FROM NEW.bonus_policy_id
      AND r.retirement_version IS NOT DISTINCT FROM NEW.compensation_retirement_version
      AND r.direct_amount=CASE WHEN NEW.direct_referral_enabled THEN 0 ELSE NEW.direct_referral_allocation END
      AND r.binary_amount=CASE WHEN NEW.package_binary_enabled THEN 0 ELSE NEW.binary_commission_allocation END) THEN
    RAISE EXCEPTION 'Registration bonus retention evidence is incomplete.' USING ERRCODE='23514';
  END IF;
  IF NEW.compensation_retirement_version IS NOT NULL AND (NEW.direct_referral_enabled OR NEW.package_binary_enabled) THEN
    RAISE EXCEPTION 'Retired registration bonuses cannot be enabled.' USING ERRCODE='23514';
  END IF;
  IF (NOT NEW.package_binary_enabled AND EXISTS(SELECT 1 FROM public.binary_reserve_lots WHERE registration_financial_id=NEW.id))
    OR (NOT NEW.package_binary_enabled AND EXISTS(SELECT 1 FROM public.binary_settlement_events WHERE source_kind='registration' AND source_event_id=NEW.pin_id))
    OR (NOT NEW.direct_referral_enabled AND EXISTS(SELECT 1 FROM public.direct_referral_settlement_events WHERE registration_financial_id=NEW.id)) THEN
    RAISE EXCEPTION 'Disabled registration bonuses cannot create settlement or reserve obligations.' USING ERRCODE='23514';
  END IF;
  RETURN NULL;
END $$;

CREATE FUNCTION public.guard_recruitment_retirement() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE retirement record;
BEGIN
  SELECT * INTO retirement FROM public.compensation_retirements WHERE effective_at<=transaction_timestamp();
  IF retirement.version IS NULL THEN RETURN NEW; END IF;
  IF TG_TABLE_NAME='registration_bonus_policies' THEN
    RAISE EXCEPTION 'Registration bonuses are retired; new ON/OFF policies are unavailable.' USING ERRCODE='23514';
  ELSIF TG_TABLE_NAME='upgrade_financials' THEN
    RAISE EXCEPTION 'New package upgrades are retired.' USING ERRCODE='23514';
  ELSIF TG_TABLE_NAME='pins' THEN
    IF NEW.pin_type='upgrade' OR NEW.package_id<>retirement.registration_package_id THEN
      RAISE EXCEPTION 'Only the retained registration package may receive new PINs; package upgrades are retired.' USING ERRCODE='23514';
    END IF;
  ELSIF TG_TABLE_NAME='pin_requests' THEN
    IF NEW.package_id<>retirement.registration_package_id THEN
      RAISE EXCEPTION 'Legacy package tiers are retired for new PIN requests.' USING ERRCODE='23514';
    END IF;
  ELSIF TG_TABLE_NAME='products' THEN
    IF NEW.binary_eligible AND NEW.pu_value<>1 THEN
      RAISE EXCEPTION 'A qualifying product bottle must carry exactly 1 PU.' USING ERRCODE='23514';
    END IF;
  ELSIF TG_TABLE_NAME='packages' THEN
    IF TG_OP='INSERT' OR OLD.id<>retirement.registration_package_id OR NEW.name IS DISTINCT FROM OLD.name
      OR NEW.price IS DISTINCT FROM OLD.price
      OR NEW.direct_referral_bonus IS DISTINCT FROM OLD.direct_referral_bonus
      OR NEW.pairing_bonus_value IS DISTINCT FROM OLD.pairing_bonus_value
      OR NEW.daily_referral_cap IS DISTINCT FROM OLD.daily_referral_cap
      OR NEW.direct_referral_cap_enabled IS DISTINCT FROM OLD.direct_referral_cap_enabled THEN
      RAISE EXCEPTION 'Package tiers and legacy recruitment bonus fields are retired.' USING ERRCODE='23514';
    END IF;
  ELSIF TG_TABLE_NAME='package_upgrade_paths' OR TG_TABLE_NAME='package_upgrade_products' THEN
    RAISE EXCEPTION 'Package upgrade configuration is retired.' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER a_recruitment_retirement BEFORE INSERT ON public.registration_bonus_policies FOR EACH ROW EXECUTE FUNCTION public.guard_recruitment_retirement();
CREATE TRIGGER a_recruitment_retirement BEFORE INSERT ON public.upgrade_financials FOR EACH ROW EXECUTE FUNCTION public.guard_recruitment_retirement();
CREATE TRIGGER a_recruitment_retirement BEFORE INSERT ON public.pins FOR EACH ROW EXECUTE FUNCTION public.guard_recruitment_retirement();
CREATE TRIGGER a_recruitment_retirement BEFORE INSERT ON public.pin_requests FOR EACH ROW EXECUTE FUNCTION public.guard_recruitment_retirement();
CREATE TRIGGER a_recruitment_retirement BEFORE INSERT OR UPDATE ON public.packages FOR EACH ROW EXECUTE FUNCTION public.guard_recruitment_retirement();
CREATE TRIGGER a_recruitment_retirement BEFORE INSERT OR UPDATE ON public.products FOR EACH ROW EXECUTE FUNCTION public.guard_recruitment_retirement();
CREATE TRIGGER a_recruitment_retirement BEFORE INSERT OR UPDATE OR DELETE ON public.package_upgrade_paths FOR EACH ROW EXECUTE FUNCTION public.guard_recruitment_retirement();
CREATE TRIGGER a_recruitment_retirement BEFORE INSERT OR UPDATE OR DELETE ON public.package_upgrade_products FOR EACH ROW EXECUTE FUNCTION public.guard_recruitment_retirement();
REVOKE ALL ON FUNCTION public.guard_recruitment_retirement() FROM PUBLIC;

-- Keep unit amounts and historical pairs intact. Future matches use 1 PU on
-- each leg; there is no new funding rate or guaranteed pair payout in this change.
INSERT INTO public.system_settings(id,key,value,updated_at)
VALUES(gen_random_uuid(),'product_binary_pu_per_leg','1',transaction_timestamp())
ON CONFLICT(key) DO UPDATE SET value='1',updated_at=EXCLUDED.updated_at;
CREATE FUNCTION public.guard_retired_product_matching() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF TG_OP='DELETE' THEN
    IF OLD.key='product_binary_pu_per_leg' THEN RAISE EXCEPTION 'Product Binary matching is fixed at 1 PU per leg.' USING ERRCODE='23514'; END IF;
    RETURN OLD;
  END IF;
  IF (TG_OP='UPDATE' AND OLD.key='product_binary_pu_per_leg' AND NEW.key<>OLD.key)
    OR (NEW.key='product_binary_pu_per_leg' AND NEW.value<>'1') THEN
    RAISE EXCEPTION 'Product Binary matching is fixed at 1 PU per leg.' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER fixed_product_matching BEFORE INSERT OR UPDATE OR DELETE ON public.system_settings FOR EACH ROW EXECUTE FUNCTION public.guard_retired_product_matching();
CREATE TRIGGER settings_preserve_fixed_matching BEFORE TRUNCATE ON public.system_settings FOR EACH STATEMENT EXECUTE FUNCTION public.reject_financial_history_change();
REVOKE ALL ON FUNCTION public.guard_retired_product_matching() FROM PUBLIC;

DO $$ DECLARE definition text; marker text; BEGIN
  SELECT pg_get_functiondef('public.configure_financial_runtime_role(text)'::regprocedure) INTO definition;
  marker:='''registration_bonus_retentions'',';
  IF position(marker IN definition)=0 THEN RAISE EXCEPTION 'Registration bonus runtime provisioning is required.'; END IF;
  EXECUTE replace(definition,marker,marker||' ''compensation_retirements'', ''registration_bonus_policies'',');
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='hiroma_app_runtime') THEN
    REVOKE ALL ON public.compensation_retirements FROM hiroma_app_runtime;
    GRANT SELECT ON public.compensation_retirements TO hiroma_app_runtime;
    REVOKE INSERT ON public.registration_bonus_policies FROM hiroma_app_runtime;
  END IF;
END $$;
COMMIT;
