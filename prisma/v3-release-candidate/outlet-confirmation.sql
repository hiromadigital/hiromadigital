-- After reseller-settlement.sql. Existing receipts retain independent admin review.
BEGIN;
SET LOCAL search_path=public;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='20s';
ALTER TABLE v3_sale_submissions ADD COLUMN tendered numeric(12,2)
 CHECK(tendered>=price*units AND (method='cash' OR tendered=price*units));
GRANT INSERT(tendered) ON v3_sale_submissions TO hiroma_app_runtime;
ALTER TABLE v3_handover_evidence DROP CONSTRAINT v3_handover_evidence_check,
 ADD CONSTRAINT v3_distinct_buyer CHECK(checked_by<>buyer_id);

-- Preserve installed stock, funding and sponsor checks. Abort on unexpected definitions.
DO $patch$
DECLARE body text; prior text; revised text;
BEGIN
 SELECT pg_get_functiondef(oid) INTO STRICT body FROM pg_proc
 WHERE pronamespace='public'::regnamespace AND proname='v3_check_submission';
 body:=replace(body,chr(13),'');
 prior:=$old$OR NOT EXISTS(SELECT FROM users WHERE id=NEW.reviewer AND role='admin' AND status='active' AND NOT login_disabled)
    OR NEW.reviewer IN (NEW.buyer_id,NEW.outlet_id)$old$;
 revised:=$new$OR NEW.reviewer=NEW.buyer_id
    OR NOT EXISTS(SELECT FROM users WHERE id=NEW.reviewer AND status='active' AND NOT login_disabled AND
      ((role='admin' AND NEW.reviewer<>NEW.outlet_id) OR
       (role='city' AND NEW.reviewer=NEW.outlet_id AND NEW.approved AND OLD.tendered IS NOT NULL)))$new$;
 IF strpos(body,prior)=0 THEN RAISE EXCEPTION 'Unexpected submission validator'; END IF;
 EXECUTE replace(body,prior,revised);
 SELECT pg_get_functiondef(oid) INTO STRICT body FROM pg_proc
 WHERE pronamespace='public'::regnamespace AND proname='v3_post_bottle_order';
 prior:=$old$a.role='admin' AND a.status='active'$old$;
 revised:=$new$(a.role='admin' OR (a.role='city' AND a.id=h.outlet_id AND EXISTS(
    SELECT FROM v3_sale_submissions sub WHERE sub.ticket=h.ticket AND sub.outlet_id=a.id
      AND sub.buyer_id=h.buyer_id AND sub.payment_ref=h.payment_ref AND sub.tendered>=h.amount
  ))) AND a.status='active'$new$;
 IF strpos(body,prior)=0 THEN RAISE EXCEPTION 'Unexpected handover validator'; END IF;
 EXECUTE replace(body,prior,revised);
END $patch$;
COMMIT;
