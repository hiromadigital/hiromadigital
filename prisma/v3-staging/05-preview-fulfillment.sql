BEGIN;
DO $$ BEGIN
 IF current_database() <> 'hiroma_v3_stage' THEN RAISE EXCEPTION 'Local preview only'; END IF;
END $$;
-- Nulls preserve earlier test orders.
ALTER TABLE public.v3_preview_orders
 ADD COLUMN delivery_address text CHECK(length(delivery_address) BETWEEN 1 AND 600),
 ADD COLUMN pickup_scheduled_at timestamptz,
 ADD CONSTRAINT preview_schedule_method CHECK (delivery_address IS NULL OR
   ((outlet='Hiroma Main') = (pickup_scheduled_at IS NULL)));
COMMIT;
