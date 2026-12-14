BEGIN;
-- Existing accounts remain intact. New identities can claim a single slot,
-- including under concurrent registrations using different ID documents.
ALTER TABLE public.identity_account_limits DROP CONSTRAINT identity_account_maximum_seven,
  ALTER COLUMN max_allowed SET DEFAULT 1;
UPDATE public.identity_account_limits SET max_allowed=greatest(1,count);
ALTER TABLE public.identity_account_limits ADD CONSTRAINT identity_capacity_frozen
  CHECK(max_allowed=greatest(1,count));
ALTER TABLE public.name_cap_registry ALTER COLUMN max_allowed SET DEFAULT 1;
DO $$
DECLARE d text;
BEGIN
  SELECT pg_get_functiondef('public.enforce_lifetime_person_accounts()'::regprocedure) INTO d;
  IF strpos(d,'person_account_totals.account_count<7')=0 THEN
    RAISE EXCEPTION 'Unknown identity policy';
  END IF;
  EXECUTE replace(replace(d,'person_account_totals.account_count<7','person_account_totals.account_count<1'),
    'Maximum accounts (7) reached for this person, including inactive and suspended accounts.',
    'This person already has a reseller account. Please use account recovery.');
END $$;

-- The placement parent can still be earning activation stamps. Only the
-- sponsor must be eligible. Legacy resellers have no activation record.
CREATE FUNCTION public.require_active_registration_sponsor() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.users WHERE id=NEW.user_id AND role='reseller') THEN
    RETURN NEW;
  END IF;
  PERFORM 1 FROM public.users u
    WHERE u.id=NEW.sponsor_id AND u.status='active' AND u.id<>NEW.user_id
      AND (u.username='hiroma' OR (u.role='reseller' AND EXISTS (
        SELECT 1 FROM public.reseller_profiles p WHERE p.user_id=u.id AND p.is_active
      ) AND NOT EXISTS (
        SELECT 1 FROM public.member_activation a WHERE a.user_id=u.id AND a.activated_at IS NULL
      ))) FOR SHARE OF u;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Select an activated reseller as sponsor.' USING ERRCODE='23514';
  END IF;
  IF NOT EXISTS (
    WITH RECURSIVE path AS (
      SELECT id,parent_id,user_id FROM public.binary_tree_nodes WHERE id=NEW.parent_id
      UNION
      SELECT n.id,n.parent_id,n.user_id FROM public.binary_tree_nodes n JOIN path ON n.id=path.parent_id
    ) SELECT 1 FROM path WHERE user_id=NEW.sponsor_id
  ) THEN
    RAISE EXCEPTION 'Placement must be within the sponsor team.' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.require_active_registration_sponsor() FROM PUBLIC;
CREATE TRIGGER registration_sponsor_guard BEFORE INSERT ON public.binary_tree_nodes
FOR EACH ROW EXECUTE FUNCTION public.require_active_registration_sponsor();
COMMIT;
