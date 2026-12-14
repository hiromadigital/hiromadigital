BEGIN;
DO $$ BEGIN
 IF current_database() <> 'hiroma_v3_stage' THEN RAISE EXCEPTION 'Local preview only'; END IF;
END $$;
ALTER TABLE public.v3_preview_orders
 ADD COLUMN recipient_name varchar(120),
 ADD COLUMN recipient_mobile varchar(11),
 ADD COLUMN fulfillment_notes varchar(200),
 ADD COLUMN payment_method text,
 ADD CONSTRAINT preview_checkout_details CHECK (
   payment_method IS NULL OR
   (outlet='Hiroma Main' AND payment_method='payment_after_shipping_quote'
    AND recipient_name IS NOT NULL AND recipient_mobile IS NOT NULL AND recipient_mobile ~ '^09[0-9]{9}$')
   OR (outlet<>'Hiroma Main' AND payment_method IN ('cash_on_pickup','gcash','bank_transfer'))
 );
COMMIT;
