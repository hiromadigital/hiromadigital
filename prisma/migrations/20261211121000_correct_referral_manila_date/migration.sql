-- Prisma timestamp-without-time-zone stores UTC. Convert to an instant before extracting the Manila date.
-- Preserve all immutable historical settlements and amounts.


CREATE OR REPLACE FUNCTION "validate_direct_referral_settlement_insert"()
RETURNS TRIGGER AS $$
DECLARE
  financial RECORD;
  sponsor RECORD;
  system_account_count INTEGER;
  expected_opening INTEGER;
  expected_eligible BOOLEAN;
  expected_cap_exceeded BOOLEAN;
  expected_payable DECIMAL(12,2);
  expected_retained DECIMAL(12,2);
  expected_closing INTEGER;
  expected_disposition TEXT;
  normal_match_count INTEGER;
  retained_match_count INTEGER;
BEGIN
  NEW."created_at" := transaction_timestamp();

  SELECT rf."id", rf."pin_id", rf."reseller_id", rf."direct_referral_allocation"
  INTO financial
  FROM "registration_financials" rf
  WHERE rf."id" = NEW."registration_financial_id"
    AND rf."pin_id" = NEW."source_event_id"
    AND rf."reseller_id" = NEW."referred_user_id"
    AND rf."payment_status" = 'paid'
  FOR SHARE;

  IF financial."id" IS NULL
     OR NEW."source_allocation" IS DISTINCT FROM financial."direct_referral_allocation"
     OR NEW."settlement_day" IS DISTINCT FROM
        (transaction_timestamp() AT TIME ZONE 'Asia/Manila')::date THEN
    RAISE EXCEPTION 'Direct Referral event does not match one paid registration allocation.' USING ERRCODE = '23514';
  END IF;

  IF NEW."disposition" = 'retained_system_root' THEN
    SELECT COUNT(*)::INTEGER
    INTO system_account_count
    FROM "users" account
    WHERE account."id" = NEW."sponsor_user_id"
      AND account."username" = 'hiroma'
      AND account."role" = 'admin'::"Role";

    IF system_account_count IS DISTINCT FROM 1
       OR NEW."sponsor_package_id" IS NOT NULL
       OR NEW."package_name_snapshot" IS DISTINCT FROM 'Hiroma system root'
       OR NEW."sponsor_bonus_snapshot" IS DISTINCT FROM 0
       OR NEW."cap_enabled"
       OR NEW."cap_limit" IS DISTINCT FROM 0
       OR NEW."opening_daily_referral_count" IS DISTINCT FROM 0
       OR NEW."closing_daily_referral_count" IS DISTINCT FROM 0
       OR NEW."recipient_eligible"
       OR NEW."payable_amount" IS DISTINCT FROM 0
       OR NEW."retained_amount" IS DISTINCT FROM NEW."source_allocation"
       OR NEW."normal_commission_id" IS NOT NULL
       OR NEW."retained_commission_id" IS NOT NULL THEN
      RAISE EXCEPTION 'Hiroma root Direct Referral retention is not exact.' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;

  SELECT profile."package_id",
         package."name" AS package_name,
         package."direct_referral_bonus"::DECIMAL(12,2) AS sponsor_bonus,
         COALESCE(package."direct_referral_cap_enabled", true) AS cap_enabled,
         GREATEST(COALESCE(package."daily_referral_cap", 10), 0)::INTEGER AS cap_limit,
         user_row."role"::TEXT AS role,
         user_row."status"::TEXT AS status,
         CASE
           WHEN (profile."last_referral_date" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Manila')::date = NEW."settlement_day"
             THEN GREATEST(profile."daily_referral_count", 0)
           ELSE 0
         END::INTEGER AS effective_count
  INTO sponsor
  FROM "reseller_profiles" profile
  JOIN "users" user_row ON user_row."id" = profile."user_id"
  JOIN "packages" package ON package."id" = profile."package_id"
  WHERE profile."user_id" = NEW."sponsor_user_id"
  FOR UPDATE OF profile, user_row FOR SHARE OF package;

  IF sponsor."package_id" IS NULL THEN
    RAISE EXCEPTION 'Direct Referral sponsor profile is missing.' USING ERRCODE = '23514';
  END IF;

  expected_opening := sponsor."effective_count";
  expected_eligible := sponsor."role" = 'reseller' AND sponsor."status" = 'active';
  expected_cap_exceeded := sponsor."cap_enabled" AND expected_opening >= sponsor."cap_limit";
  expected_payable := CASE
    WHEN expected_eligible AND NOT expected_cap_exceeded
      THEN LEAST(sponsor."sponsor_bonus", NEW."source_allocation")
    ELSE 0
  END;
  expected_retained := NEW."source_allocation" - expected_payable;
  expected_closing := expected_opening +
    CASE WHEN expected_eligible AND NOT expected_cap_exceeded THEN 1 ELSE 0 END;
  expected_disposition := CASE
    WHEN NOT expected_eligible THEN 'retained_ineligible'
    WHEN expected_cap_exceeded THEN 'retained_cap'
    WHEN expected_payable <= 0 THEN 'retained_package_difference'
    WHEN expected_retained > 0 THEN 'paid_with_package_remainder'
    ELSE 'paid'
  END;

  IF NEW."sponsor_package_id" IS DISTINCT FROM sponsor."package_id"
     OR NEW."package_name_snapshot" IS DISTINCT FROM sponsor."package_name"
     OR NEW."sponsor_bonus_snapshot" IS DISTINCT FROM sponsor."sponsor_bonus"
     OR NEW."cap_enabled" IS DISTINCT FROM sponsor."cap_enabled"
     OR NEW."cap_limit" IS DISTINCT FROM sponsor."cap_limit"
     OR NEW."opening_daily_referral_count" IS DISTINCT FROM expected_opening
     OR NEW."closing_daily_referral_count" IS DISTINCT FROM expected_closing
     OR NEW."recipient_eligible" IS DISTINCT FROM expected_eligible
     OR NEW."disposition" IS DISTINCT FROM expected_disposition
     OR NEW."payable_amount" IS DISTINCT FROM expected_payable
     OR NEW."retained_amount" IS DISTINCT FROM expected_retained THEN
    RAISE EXCEPTION 'Direct Referral event does not match locked sponsor package, eligibility, or cap state.' USING ERRCODE = '23514';
  END IF;

  SELECT COUNT(*)::INTEGER
  INTO normal_match_count
  FROM "commissions" commission
  WHERE commission."id" = NEW."normal_commission_id"
    AND commission."event_key" =
        'registration:' || NEW."source_event_id" || ':direct:' || NEW."sponsor_user_id" || ':payable'
    AND commission."source_event_kind" = 'registration'
    AND commission."source_event_id" = NEW."source_event_id"
    AND commission."rule_version" = 'registration-direct-v1'
    AND commission."user_id" = NEW."sponsor_user_id"
    AND commission."type" = 'direct_referral'::"CommissionType"
    AND commission."amount" = NEW."payable_amount"
    AND commission."source_user_id" = NEW."referred_user_id"
    AND commission."is_pair_overflow" = false
    AND commission."overflow_to" IS NULL;

  IF (NEW."payable_amount" > 0 AND normal_match_count IS DISTINCT FROM 1)
     OR (NEW."payable_amount" = 0 AND NEW."normal_commission_id" IS NOT NULL) THEN
    RAISE EXCEPTION 'Direct Referral payable commission does not match its exact event.' USING ERRCODE = '23514';
  END IF;

  SELECT COUNT(*)::INTEGER
  INTO retained_match_count
  FROM "commissions" commission
  JOIN "users" hiroma ON hiroma."id" = commission."user_id"
  WHERE commission."id" = NEW."retained_commission_id"
    AND commission."source_event_kind" = 'registration'
    AND commission."source_event_id" = NEW."source_event_id"
    AND commission."rule_version" = 'registration-direct-v1'
    AND commission."type" = 'direct_referral'::"CommissionType"
    AND commission."amount" = NEW."retained_amount"
    AND commission."source_user_id" = NEW."referred_user_id"
    AND commission."is_pair_overflow" = true
    AND commission."overflow_to" = commission."user_id"
    AND hiroma."username" = 'hiroma'
    AND hiroma."role" = 'admin'::"Role";

  IF (NEW."retained_amount" > 0 AND retained_match_count IS DISTINCT FROM 1)
     OR (NEW."retained_amount" = 0 AND NEW."retained_commission_id" IS NOT NULL) THEN
    RAISE EXCEPTION 'Direct Referral retained commission does not match its exact event.' USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION "verify_direct_referral_settlement_commit"()
RETURNS TRIGGER AS $$
DECLARE
  effective_closing INTEGER;
  sponsor_node_count INTEGER;
  linked_commission_count INTEGER;
BEGIN
  SELECT COUNT(*)::INTEGER
  INTO sponsor_node_count
  FROM "binary_tree_nodes" node
  WHERE node."user_id" = NEW."referred_user_id"
    AND node."sponsor_id" = NEW."sponsor_user_id";

  IF sponsor_node_count IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'Direct Referral event sponsor does not match the committed genealogy.' USING ERRCODE = '23514';
  END IF;

  IF NEW."disposition" <> 'retained_system_root' THEN
    SELECT CASE
             WHEN (profile."last_referral_date" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Manila')::date = NEW."settlement_day"
               THEN GREATEST(profile."daily_referral_count", 0)
             ELSE 0
           END::INTEGER
    INTO effective_closing
    FROM "reseller_profiles" profile
    WHERE profile."user_id" = NEW."sponsor_user_id";

    IF effective_closing IS DISTINCT FROM NEW."closing_daily_referral_count" THEN
      RAISE EXCEPTION 'Direct Referral sponsor daily counter does not match the immutable event closing state.' USING ERRCODE = '23514';
    END IF;
  END IF;

  SELECT COUNT(*)::INTEGER
  INTO linked_commission_count
  FROM "commissions" commission
  WHERE commission."type" = 'direct_referral'::"CommissionType"
    AND commission."rule_version" = 'registration-direct-v1'
    AND commission."source_event_kind" = 'registration'
    AND commission."source_event_id" = NEW."source_event_id";

  IF linked_commission_count IS DISTINCT FROM
     ((NEW."normal_commission_id" IS NOT NULL)::INTEGER +
      (NEW."retained_commission_id" IS NOT NULL)::INTEGER) THEN
    RAISE EXCEPTION 'Direct Referral source has commissions outside its exact settlement event.' USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
-- Preserve the existing protected trigger boundary; do not grant runtime UPDATE on immutable ledgers.
ALTER FUNCTION public.validate_direct_referral_settlement_insert() SECURITY DEFINER;
ALTER FUNCTION public.validate_direct_referral_settlement_insert() SET search_path = pg_catalog, public, pg_temp;
