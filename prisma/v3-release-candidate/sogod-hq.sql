BEGIN;
SET LOCAL lock_timeout='4s';
SET LOCAL search_path=public;
-- This one-time assignment binds account IDs, never a role, name pattern or a new branch.
CREATE TABLE hq_site (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 outlet text UNIQUE NOT NULL REFERENCES users(id),
 company text NOT NULL REFERENCES users(id) CHECK(company<>outlet)
);
INSERT INTO hq_site(outlet,company)
SELECT b.id,a.id FROM users b JOIN distributor_profiles d ON d.user_id=b.id CROSS JOIN users a
WHERE b.username='branch.sogod' AND b.role='city' AND b.status='active' AND d.is_active AND d.dist_level='branch'
 AND a.username='hiroadmin' AND a.role='admin' AND a.status='active';
DO $$ BEGIN IF NOT EXISTS(SELECT FROM hq_site) THEN RAISE EXCEPTION 'Sogod or company account missing'; END IF; END $$;
CREATE TABLE hq_dispatch(
 order_id text PRIMARY KEY REFERENCES orders(id),
 kind text NOT NULL CHECK(kind IN ('City','Dealer')),
 prepared_by text REFERENCES users(id), prepared_at timestamptz,
 ready_by text REFERENCES users(id), ready_at timestamptz,
 released_by text REFERENCES users(id), released_at timestamptz,
 received_by text REFERENCES users(id), received_at timestamptz,
 electronic_ref text UNIQUE,
 CHECK(received_at IS NULL OR released_at IS NOT NULL)
);
CREATE TABLE hq_close(
 id uuid PRIMARY KEY, business_day date NOT NULL, opening numeric(14,2) NOT NULL CHECK(opening>=0),
 cash numeric(14,2) NOT NULL, electronic numeric(14,2) NOT NULL,
 expenses numeric(14,2) NOT NULL CHECK(expenses>=0), counted numeric(14,2) NOT NULL CHECK(counted>=0),
 deposit numeric(14,2) NOT NULL CHECK(deposit BETWEEN 0 AND counted),
 bank_ref text,proof text,notes text,submitted_by text NOT NULL REFERENCES users(id),
 submitted_at timestamptz NOT NULL DEFAULT now(),reviewer text REFERENCES users(id),
 reviewed_at timestamptz,review_note text,state text NOT NULL DEFAULT 'submitted' CHECK(state IN ('submitted','verified','rejected')),
 CHECK(deposit=0 OR (proof IS NOT NULL AND bank_ref IS NOT NULL))
);
CREATE UNIQUE INDEX hq_one_day ON hq_close(business_day) WHERE state<>'rejected';
CREATE UNIQUE INDEX hq_bank_ref ON hq_close(lower(bank_ref)) WHERE state<>'rejected';
CREATE VIEW hq_collections WITH(security_invoker=true) AS
 SELECT o.id source,o.order_number::text receipt,coalesce(o.paid_at,o.created_at) AT TIME ZONE 'UTC' stamp,o.payment_method::text method,
 o.total_amount amount,coalesce(h.kind,CASE WHEN o.is_non_member_sale THEN 'Walk-in' ELSE 'Customer' END) channel
 FROM orders o JOIN hq_site a ON a.outlet=o.seller_id LEFT JOIN hq_dispatch h ON h.order_id=o.id
 WHERE o.payment_status='paid' AND o.status<>'cancelled'
 UNION ALL SELECT s.ticket::text,s.payment_ref,r.settled_at,s.method::text,s.price::numeric*s.units,'Member'
 FROM v3_sales_history s JOIN hq_site a ON a.outlet=s.outlet_id
 JOIN v3_retail_receipts r ON r.payment_ref=s.payment_ref AND r.outlet_id=s.outlet_id WHERE s.approved
 UNION ALL SELECT t.id::text,t.receipt_number::text,t.local_created_at,t.payment_method_snapshot::text,t.amount_snapshot,'Registration'
 FROM pos_registration_intakes t JOIN hq_site a ON t.owner_id=a.outlet
 WHERE t.status IN ('released_pending_encoding','encoding_in_progress','registration_completed')
 UNION ALL SELECT p.id::text,p.receipt_number::text,coalesce(p.finalized_at,p.server_received_at),p.payment_method_snapshot::text,p.total_snapshot,'POS'
 FROM pos_transactions p JOIN hq_site a ON p.owner_id=a.outlet
 WHERE p.order_id IS NULL AND p.status IN ('approved','finalized') AND p.transaction_type::text IN ('member_sale','non_member_sale');
REVOKE ALL ON hq_site,hq_dispatch,hq_close,hq_collections FROM PUBLIC,anon,authenticated,service_role,hiroma_app_runtime;
GRANT SELECT ON hq_site,hq_dispatch,hq_close,hq_collections TO hiroma_app_runtime;
GRANT INSERT,UPDATE ON hq_dispatch,hq_close TO hiroma_app_runtime;
COMMIT;
