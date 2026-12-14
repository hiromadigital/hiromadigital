BEGIN;
DO $$
DECLARE b text; a uuid:=gen_random_uuid();
BEGIN
 IF current_database()<>'hiroma_v3_stage' THEN RAISE EXCEPTION 'Local only'; END IF;
 SELECT user_id INTO STRICT b FROM v3_memberships LIMIT 1;
 UPDATE inventory SET quantity=2,reserved_quantity=1 WHERE owner_id='preview_sogod' AND product_id='preview_hades';
 FOR i IN 1..2 LOOP
  INSERT INTO v3_preview_orders(member_id,request_id,product_id,scent,quantity,outlet,unit_price,payment_method)
  VALUES(b,a,'preview_hades','Hades',1,'Sogod Branch',249,'cash_on_pickup') ON CONFLICT DO NOTHING;
 END LOOP;
 BEGIN
  INSERT INTO v3_preview_orders(member_id,request_id,product_id,scent,quantity,outlet,unit_price,payment_method)
  VALUES(b,gen_random_uuid(),'preview_hades','Hades',1,'Sogod Branch',249,'cash_on_pickup');
  RAISE EXCEPTION 'Oversold';
 EXCEPTION WHEN SQLSTATE 'P3011' THEN NULL; END;
 UPDATE v3_stock_holds SET state='released' WHERE member_id=b AND request_id=a;
 IF NOT EXISTS (SELECT FROM inventory WHERE owner_id='preview_sogod' AND product_id='preview_hades' AND quantity=2 AND reserved_quantity=1) THEN RAISE EXCEPTION 'Release failed'; END IF;
END $$;
ROLLBACK;
