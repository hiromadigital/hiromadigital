BEGIN;
CREATE TABLE public.v3_notification_reads (
 user_id text NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
 event_id text NOT NULL,
 read_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(user_id,event_id)
);
ALTER TABLE public.v3_notification_reads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.v3_notification_reads FROM PUBLIC,anon,authenticated,service_role,hiroma_app_runtime;
GRANT SELECT,INSERT(user_id,event_id) ON public.v3_notification_reads TO hiroma_app_runtime;
CREATE POLICY notification_reads ON public.v3_notification_reads FOR SELECT TO hiroma_app_runtime USING(true);
CREATE POLICY mark_notification ON public.v3_notification_reads FOR INSERT TO hiroma_app_runtime WITH CHECK(user_id LIKE 'v3\_%' ESCAPE '\');
COMMIT;
