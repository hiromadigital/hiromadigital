BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL search_path=public;
-- Owner-only backfill journal. A confirmed off-system cash sale has no QR proof.
CREATE TABLE v3_special_cash_sales(
 ticket uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 payment_ref text UNIQUE NOT NULL CHECK(payment_ref LIKE 'OFFLINE-%'),
 outlet_id text NOT NULL REFERENCES v3_pilot_outlets(outlet_id),
 buyer_id text UNIQUE NOT NULL REFERENCES v3_memberships(user_id),
 sponsor_id text NOT NULL REFERENCES users(id) CHECK(sponsor_id<>buyer_id),
 product_id text NOT NULL REFERENCES v3_bottle_catalog(product_id),
 sold_on date NOT NULL, recorded_at timestamptz NOT NULL DEFAULT now(),
 reason text NOT NULL, recorded_by text DEFAULT current_user NOT NULL,
 stock_after integer NOT NULL CHECK(stock_after>=0),
 units integer NOT NULL DEFAULT 1 CHECK(units=1),
 price integer NOT NULL DEFAULT 199 CHECK(price=199),
 sponsor_override integer NOT NULL DEFAULT 10 CHECK(sponsor_override=10),
 nationwide_pool integer NOT NULL DEFAULT 0 CHECK(nationwide_pool=0),
 company_funding integer NOT NULL DEFAULT 10 CHECK(company_funding=sponsor_override)
);
CREATE TRIGGER immutable BEFORE DELETE OR UPDATE ON v3_special_cash_sales FOR EACH ROW EXECUTE FUNCTION v3_lock_journal();
CREATE TABLE v3_special_sms(ticket uuid PRIMARY KEY REFERENCES v3_special_cash_sales,attempted_at timestamptz DEFAULT now(),status text NOT NULL);
ALTER TABLE v3_special_cash_sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE v3_special_sms ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON v3_special_cash_sales,v3_special_sms FROM PUBLIC,anon,authenticated,service_role,hiroma_app_runtime;
CREATE VIEW v3_sales_history AS
 SELECT ticket,payment_ref,outlet_id,buyer_id,product_id,units,price,method,tendered,channel,submitted_at,approved,reviewed_at FROM v3_sale_submissions
 UNION ALL
 SELECT ticket,payment_ref,outlet_id,buyer_id,product_id,units,price,'cash',price::numeric,'branch',
 sold_on::timestamp AT TIME ZONE 'Asia/Manila',true,recorded_at FROM v3_special_cash_sales;
CREATE OR REPLACE VIEW v3_retail_receipts AS
 SELECT payment_ref,outlet_id,member_id,sponsor_id,units,affiliate,sponsor_override,nationwide_pool,load_debit,settled_at FROM v3_bottle_orders
 UNION ALL
 SELECT payment_ref,outlet_id,buyer_id,sponsor_id,units,0,sponsor_override,nationwide_pool,0::numeric(12,2),recorded_at FROM v3_special_cash_sales;
CREATE VIEW v3_wallet_entries AS
 SELECT beneficiary,bucket,amount,credited_at FROM v3_reward_credits
 UNION ALL SELECT sponsor_id,'override',sponsor_override,recorded_at FROM v3_special_cash_sales;
REVOKE ALL ON v3_wallet_entries,v3_sales_history FROM PUBLIC,anon,authenticated,service_role,hiroma_app_runtime;
GRANT SELECT ON v3_wallet_entries,v3_sales_history TO hiroma_app_runtime;
CREATE OR REPLACE VIEW v3_member_balances WITH (security_invoker=true) AS
 SELECT m.user_id,m.verified_bottles,coalesce(c.total,0) AS earned,
 CASE WHEN m.verified_bottles<5 THEN coalesce(c.total,0) ELSE 0 END AS pending,
 CASE WHEN m.verified_bottles>=5 THEN coalesce(c.total,0) ELSE 0 END AS available
 FROM v3_memberships m LEFT JOIN (
 SELECT beneficiary,sum(amount) total FROM v3_wallet_entries WHERE bucket IN ('affiliate','override') GROUP BY beneficiary
 ) c ON c.beneficiary=m.user_id;
CREATE VIEW v3_receipt_sms AS SELECT ticket,status FROM v3_reward_sms UNION ALL SELECT ticket,status FROM v3_special_sms;
REVOKE ALL ON v3_receipt_sms FROM PUBLIC,anon,authenticated,service_role,hiroma_app_runtime;
GRANT SELECT ON v3_receipt_sms TO hiroma_app_runtime;
COMMIT;
