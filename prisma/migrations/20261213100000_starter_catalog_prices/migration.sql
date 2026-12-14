BEGIN;
-- Only a saved reference product supplies prices. No Starter means no quote.
CREATE FUNCTION public.starter_prices() RETURNS integer[]
LANGUAGE sql STABLE SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT (SELECT ARRAY[p.price::int,p.reseller_price::int,p.city_price::int,p.cost_price::int]
   FROM public.packages k JOIN public.package_products pp ON pp.package_id=k.id
   JOIN public.products p ON p.id=pp.product_id WHERE k.single_bottle_starter)
$$;

CREATE FUNCTION public.check_starter_prices() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE v integer[]:=public.starter_prices();
BEGIN
 IF EXISTS (SELECT 1 FROM public.packages k
   LEFT JOIN public.registration_scent_options s ON s.package_id=k.id
   LEFT JOIN public.products p ON p.id=s.product_id
   WHERE k.single_bottle_starter AND (
     v IS NULL OR p.id IS NULL OR NOT p.is_active OR NOT p.binary_eligible OR p.pu_value<>1
     OR NOT (v[1]>v[2] AND v[2]>v[3] AND v[3]>=v[4]+30 AND v[4]>0)
     OR (p.price,p.reseller_price,p.city_price,p.cost_price,coalesce(nullif(p.branch_price,0),p.cost_price))
       IS DISTINCT FROM (v[1],v[2],v[3],v[4],v[4])
     OR (k.registration_customer_price,k.registration_product_value) IS DISTINCT FROM (v[1],v[2])
   )) THEN RAISE EXCEPTION 'Starter scents must share valid product prices and funding.' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.check_starter_prices() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER starter_prices_product AFTER UPDATE ON public.products
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.check_starter_prices();
CREATE CONSTRAINT TRIGGER starter_prices_package AFTER UPDATE ON public.packages
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.check_starter_prices();
CREATE CONSTRAINT TRIGGER starter_prices_scents AFTER INSERT OR UPDATE OR DELETE ON public.registration_scent_options
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.check_starter_prices();

-- Retain sealed monetary values on historical PINs. Validate new issuance
-- against the current package. Activation and wallet debits share one rate.
DO $$
DECLARE d text; change record;
BEGIN
 FOR change IN SELECT * FROM (VALUES
 ('registration_snapshot_is_valid(jsonb,text)','customer_payment_value <> 249',
  'customer_payment_value IS DISTINCT FROM (snapshot->''products''->0->>''srp_snapshot'')::numeric'),
 ('validate_registration_pin_snapshot()','NEW.registration_customer_payment_snapshot=249',
  'NEW.registration_customer_payment_snapshot=(public.starter_prices())[1] AND pkg.registration_product_value=(public.starter_prices())[2]'),
 ('open_member_activation()','NEW.customer_payment=249','NEW.customer_payment>0'),
 ('check_activation_item()','NEW.unit_price<>199','NEW.unit_price<>(public.starter_prices())[2]'),
 ('check_activation_item()','price=249','price=(public.starter_prices())[1]'),
 ('check_activation_item()','p.city_price=179 AND p.reseller_price=199','p.city_price=(public.starter_prices())[3] AND p.reseller_price=(public.starter_prices())[2]'),
 ('check_activation_item()','NEW.unit_price<>249 OR NEW.subtotal<>249*NEW.quantity',
  'NEW.unit_price<>(public.starter_prices())[1] OR NEW.subtotal<>NEW.unit_price*NEW.quantity'),
 ('check_activation_item()','AND pu_value=1 AND price=(public.starter_prices())[1]',
  'AND pu_value=1 AND price=(public.starter_prices())[1] AND reseller_price=(public.starter_prices())[2] AND city_price=(public.starter_prices())[3] AND cost_price=(public.starter_prices())[4]'),
 ('spend_city_load(text,text,text,text,text,integer)','50*units','((public.starter_prices())[1]-(public.starter_prices())[2])*units'),
 ('check_city_load_sale()','a.bottles*50','a.bottles*((public.starter_prices())[1]-(public.starter_prices())[2])'),
 ('check_city_load_sale()','a.bottles*249','a.bottles*(public.starter_prices())[1]')
 ) AS edits(fn,original,replacement) LOOP
   SELECT pg_get_functiondef(('public.'||change.fn)::regprocedure) INTO d;
   IF strpos(d,change.original)=0 THEN RAISE EXCEPTION 'Unexpected pricing validator %',change.fn; END IF;
   EXECUTE replace(d,change.original,change.replacement);
 END LOOP;
END $$;
COMMIT;
