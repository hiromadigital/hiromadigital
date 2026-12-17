-- One provider attempt per settled receipt. No stored phone numbers or message bodies.
BEGIN;
SET LOCAL lock_timeout='3s';
CREATE TABLE public.v3_reward_sms (
 ticket uuid PRIMARY KEY REFERENCES public.v3_sale_submissions(ticket),
 attempted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 status text NOT NULL DEFAULT 'started' CHECK(status IN ('started','accepted','unconfirmed','disabled','invalid_mobile'))
);
ALTER TABLE public.v3_reward_sms ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.v3_reward_sms FROM PUBLIC,anon,authenticated,service_role,hiroma_app_runtime;
GRANT SELECT, INSERT(ticket), UPDATE(status) ON public.v3_reward_sms TO hiroma_app_runtime;
CREATE POLICY sms_read ON public.v3_reward_sms FOR SELECT TO hiroma_app_runtime USING (true);
CREATE POLICY sms_claim ON public.v3_reward_sms FOR INSERT TO hiroma_app_runtime
 WITH CHECK (status='started' AND EXISTS (SELECT FROM public.v3_sale_submissions s
 WHERE s.ticket=v3_reward_sms.ticket AND s.approved));
CREATE POLICY sms_finish ON public.v3_reward_sms FOR UPDATE TO hiroma_app_runtime
 USING (status='started') WITH CHECK(status<>'started');
COMMIT;
