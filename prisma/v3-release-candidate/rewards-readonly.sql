-- Registration-only release. No sales, balance imports, write grants or payouts.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='20s';
CREATE TABLE public.v3_reward_credits(
  order_id uuid NOT NULL,
  bucket text NOT NULL CHECK(bucket IN ('affiliate','override','pool')),
  beneficiary text REFERENCES public.users(id),
  amount integer NOT NULL CHECK(amount>0),
  credited_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(order_id,bucket),
  CHECK((bucket='pool')=(beneficiary IS NULL)),
  CONSTRAINT v3_credit_writes_disabled CHECK(false)
);
CREATE INDEX v3_credit_owner ON public.v3_reward_credits(beneficiary,bucket,credited_at DESC);
ALTER TABLE public.v3_reward_credits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.v3_reward_credits FROM PUBLIC,hiroma_app_runtime,anon,authenticated,service_role;
CREATE POLICY read_individual_rewards ON public.v3_reward_credits
  FOR SELECT TO hiroma_app_runtime USING (beneficiary IS NOT NULL AND bucket IN ('affiliate','override'));
GRANT SELECT(beneficiary,bucket,amount,credited_at) ON public.v3_reward_credits TO hiroma_app_runtime;

-- Only applies before any withdrawal or reversal workflow is enabled.
CREATE VIEW public.v3_member_balances WITH (security_invoker=true) AS
 SELECT m.user_id, m.verified_bottles, coalesce(c.total,0) AS earned,
   CASE WHEN m.verified_bottles<5 THEN coalesce(c.total,0) ELSE 0 END AS pending,
   CASE WHEN m.verified_bottles>=5 THEN coalesce(c.total,0) ELSE 0 END AS available
 FROM public.v3_memberships m
 LEFT JOIN (
   SELECT beneficiary,sum(amount) AS total FROM public.v3_reward_credits
   WHERE bucket IN ('affiliate','override') GROUP BY beneficiary
 ) c ON c.beneficiary=m.user_id;
REVOKE ALL ON public.v3_member_balances FROM PUBLIC,hiroma_app_runtime,anon,authenticated,service_role;
GRANT SELECT ON public.v3_member_balances TO hiroma_app_runtime;
COMMIT;
