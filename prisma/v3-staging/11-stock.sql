BEGIN;
DO $$ BEGIN
 IF current_database()<>'hiroma_v3_stage' OR to_regprocedure('public.v3_legacy_frozen()') IS NULL THEN RAISE EXCEPTION 'Local V3 only'; END IF;
END $$;
LOCK TABLE v3_preview_orders, v3_preview_receipts IN ACCESS EXCLUSIVE MODE;
CREATE TABLE public.v3_stock_holds(
 member_id text, request_id uuid, owner_id text NOT NULL, product_id text NOT NULL,
 units integer NOT NULL CHECK(units BETWEEN 1 AND 10),
 state text NOT NULL DEFAULT 'held' CHECK(state IN ('held','sold','released','return_review')),
 PRIMARY KEY(member_id,request_id),
 FOREIGN KEY(member_id,request_id) REFERENCES public.v3_preview_orders,
 FOREIGN KEY(owner_id,product_id) REFERENCES public.inventory(owner_id,product_id)
);
REVOKE ALL ON public.v3_stock_holds FROM PUBLIC;
CREATE FUNCTION public.v3_hold_stock() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE seller text;
BEGIN
 seller:=CASE NEW.outlet WHEN 'Sogod Branch' THEN 'preview_sogod' WHEN 'Tacloban City Distributor' THEN 'preview_tacloban' WHEN 'Hiroma Main' THEN 'preview_main' END;
 UPDATE public.inventory i SET reserved_quantity=reserved_quantity+NEW.quantity,updated_at=now()
 WHERE owner_id=seller AND product_id=NEW.product_id AND quantity-reserved_quantity>=NEW.quantity
 AND EXISTS(SELECT FROM public.products WHERE id=NEW.product_id AND is_active AND type='physical');
 IF NOT FOUND THEN RAISE EXCEPTION 'V3 stock unavailable' USING ERRCODE='P3011'; END IF;
 INSERT INTO public.v3_stock_holds(member_id,request_id,owner_id,product_id,units)
 VALUES(NEW.member_id,NEW.request_id,seller,NEW.product_id,NEW.quantity);
 RETURN NEW;
END $$;
CREATE TRIGGER v3_hold AFTER INSERT ON public.v3_preview_orders FOR EACH ROW EXECUTE FUNCTION public.v3_hold_stock();
CREATE FUNCTION public.v3_move_stock() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF OLD.state='sold' AND NEW.state='return_review' THEN RETURN NEW; END IF;
 IF OLD.state<>'held' OR NEW.state NOT IN ('released','sold') THEN RAISE EXCEPTION 'Invalid stock transition'; END IF;
 UPDATE public.inventory SET reserved_quantity=reserved_quantity-OLD.units,
 quantity=quantity-CASE WHEN NEW.state='sold' THEN OLD.units ELSE 0 END,updated_at=now()
 WHERE owner_id=OLD.owner_id AND product_id=OLD.product_id AND reserved_quantity>=OLD.units AND quantity>=reserved_quantity;
 IF NOT FOUND THEN RAISE EXCEPTION 'Inventory reconciliation required'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER v3_move BEFORE UPDATE ON public.v3_stock_holds FOR EACH ROW EXECUTE FUNCTION public.v3_move_stock();
CREATE FUNCTION public.v3_finish_stock() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 UPDATE public.v3_stock_holds SET state=CASE WHEN TG_OP='INSERT' THEN 'sold' ELSE 'return_review' END
 WHERE member_id=NEW.member_id AND request_id=NEW.request_id;
 IF NOT FOUND AND TG_OP='INSERT' THEN RAISE EXCEPTION 'Missing hold. Reconcile pre-cutover order'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER v3_stock AFTER INSERT OR UPDATE ON public.v3_preview_receipts FOR EACH ROW EXECUTE FUNCTION public.v3_finish_stock();
COMMIT;
