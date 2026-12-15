-- Disposable V3 POS sandbox only. Historical test receipts stay outside this ledger.
BEGIN;
DO $$ BEGIN
 IF current_database()<>'hiroma_v3_stage' OR to_regclass('public.v3_pos_sales') IS NULL
 THEN RAISE EXCEPTION 'Requires local V3 POS'; END IF;
END $$;
CREATE TABLE v3_city_load_requests(
 id uuid PRIMARY KEY, owner_id text NOT NULL REFERENCES users(id) CHECK(owner_id='preview_tacloban'),
 pesos integer NOT NULL CHECK(pesos BETWEEN 1 AND 100000),
 reference text UNIQUE NOT NULL CHECK(reference ~ '^[A-Z0-9-]{6,48}$'),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE v3_city_reviews(
 id uuid PRIMARY KEY REFERENCES v3_city_load_requests(id),
 reviewer text NOT NULL REFERENCES users(id) CHECK(reviewer='preview_main'),
 approved boolean NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE v3_city_balance(
 owner_id text PRIMARY KEY REFERENCES users(id) CHECK(owner_id='preview_tacloban'),
 pesos bigint NOT NULL DEFAULT 0 CHECK(pesos>=0)
);
INSERT INTO v3_city_balance(owner_id) VALUES('preview_tacloban');
CREATE TABLE v3_city_entries(
 seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 owner_id text NOT NULL REFERENCES v3_city_balance(owner_id),
 load_id uuid UNIQUE REFERENCES v3_city_reviews(id),
 receipt uuid REFERENCES v3_pos_sales(request_id),
 kind text NOT NULL CHECK(kind IN ('load','sale','return')),
 delta integer NOT NULL, balance bigint NOT NULL CHECK(balance>=0),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(receipt,kind),
 CHECK((kind='load' AND load_id IS NOT NULL AND receipt IS NULL AND delta>0)
 OR (kind IN ('sale','return') AND receipt IS NOT NULL AND load_id IS NULL AND
 ((kind='sale' AND delta<0) OR (kind='return' AND delta>0))))
);
DO $$ DECLARE t text; r text; BEGIN
 FOREACH t IN ARRAY ARRAY['v3_city_load_requests','v3_city_reviews','v3_city_balance','v3_city_entries'] LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON %I FROM PUBLIC',t);
  FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role','hiroma_app_runtime') LOOP
   EXECUTE format('REVOKE ALL ON %I FROM %I',t,r);
  END LOOP;
  IF t<>'v3_city_balance' THEN
   EXECUTE format('CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION v3_reject_history_edit()',t);
  END IF;
 END LOOP;
END $$;
CREATE FUNCTION v3_city_post() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE city text; movement integer; after_balance bigint; sale_id uuid; topup uuid; action text;
BEGIN
 IF TG_TABLE_NAME='v3_city_reviews' THEN
  IF NOT NEW.approved THEN RETURN NEW; END IF;
  SELECT owner_id,pesos,id INTO STRICT city,movement,topup FROM v3_city_load_requests WHERE id=NEW.id;
  action:='load';
 ELSIF TG_TABLE_NAME='v3_pos_sales' THEN
  SELECT CASE o.outlet WHEN 'Tacloban City Distributor' THEN 'preview_tacloban' WHEN 'Sogod Branch' THEN 'preview_sogod' END,
   (199-o.unit_price)*o.quantity
   INTO STRICT city,movement FROM v3_preview_orders o JOIN v3_affiliate_events e
   ON e.buyer_id=o.member_id AND e.request_id=o.request_id AND e.event_kind='sale'
   AND e.quantity=o.quantity AND e.unit_price=o.unit_price AND e.sponsor_id<>o.member_id
   JOIN v3_preview_receipts p ON p.member_id=o.member_id AND p.request_id=o.request_id
   WHERE o.request_id=NEW.request_id AND o.member_id=NEW.member_id AND p.reversed_at IS NULL
   AND o.unit_price IN (219,249) AND e.amount+e.override_amount+e.pool_amount=CASE o.unit_price WHEN 249 THEN 50 ELSE 15 END*o.quantity;
  IF city IS DISTINCT FROM NEW.owner_id THEN RAISE EXCEPTION 'Wrong outlet'; END IF;
  IF city='preview_sogod' THEN RETURN NEW; END IF;
  sale_id:=NEW.request_id; action:='sale';
 ELSE
  SELECT j.owner_id,-j.delta,j.receipt INTO city,movement,sale_id FROM v3_city_entries j
   JOIN v3_pos_sales s ON s.request_id=j.receipt WHERE j.receipt=NEW.request_id AND s.member_id=NEW.member_id AND j.kind='sale';
  IF NOT FOUND THEN RETURN NEW; END IF;
  action:='return';
 END IF;
 UPDATE v3_city_balance SET pesos=pesos+movement WHERE owner_id=city AND pesos+movement>=0 RETURNING pesos INTO after_balance;
 IF NOT FOUND THEN RAISE EXCEPTION 'V3_INSUFFICIENT_LOAD'; END IF;
 INSERT INTO v3_city_entries(owner_id,load_id,receipt,kind,delta,balance)
 VALUES(city,topup,sale_id,action,movement,after_balance);
 RETURN NEW;
END $$;
CREATE TRIGGER credit_load AFTER INSERT ON v3_city_reviews FOR EACH ROW EXECUTE FUNCTION v3_city_post();
CREATE TRIGGER debit_pos AFTER INSERT ON v3_pos_sales FOR EACH ROW EXECUTE FUNCTION v3_city_post();
CREATE TRIGGER v3_wallet_return AFTER UPDATE OF reversed_at ON v3_preview_receipts
 FOR EACH ROW WHEN (OLD.reversed_at IS NULL AND NEW.reversed_at IS NOT NULL) EXECUTE FUNCTION v3_city_post();
CREATE VIEW v3_city_report WITH (security_invoker=true) AS
 SELECT j.*,e.sponsor_id,e.amount AS affiliate,e.override_amount AS override,e.pool_amount AS pool,
 -j.delta-e.amount-e.override_amount-e.pool_amount AS retained
 FROM v3_city_entries j LEFT JOIN v3_affiliate_events e ON j.receipt=e.request_id
 AND e.event_kind=CASE j.kind WHEN 'sale' THEN 'sale' ELSE 'reversal' END
 AND e.buyer_id=(SELECT member_id FROM v3_pos_sales WHERE request_id=j.receipt);
REVOKE ALL ON v3_city_report FROM PUBLIC;
COMMIT;
