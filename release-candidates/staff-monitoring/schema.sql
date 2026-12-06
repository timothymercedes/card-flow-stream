-- REVIEW CANDIDATE ONLY. Never applied automatically or imported by application code.
CREATE TABLE public.staff_monitoring_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 staff_id uuid NOT NULL,
 staff_label text NOT NULL,
 staff_role text NOT NULL,
 session_id uuid NOT NULL,
 tab_id uuid NOT NULL,
 sequence bigint NOT NULL CHECK(sequence >= 0),
 event_type text NOT NULL CHECK(event_type IN ('login','logout','heartbeat','expired','page','action')),
 received_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 visible boolean NOT NULL DEFAULT false,
 connected boolean NOT NULL DEFAULT false,
 interaction_age_ms integer CHECK(interaction_age_ms >= 0),
 section text CHECK(length(section) <= 100),
 action text CHECK(length(action) <= 100),
 resource_id uuid,
 succeeded boolean,
 UNIQUE(session_id,tab_id,sequence)
);
-- No user mutation grants; trusted collector only. No FK cascading on staff departure.
GRANT SELECT ON public.staff_monitoring_events TO authenticated;
GRANT SELECT, INSERT ON public.staff_monitoring_events TO service_role;
REVOKE ALL ON public.staff_monitoring_events FROM anon;
ALTER TABLE public.staff_monitoring_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY owner_reads_monitoring ON public.staff_monitoring_events FOR SELECT TO authenticated
 USING(public.has_role(auth.uid(),'owner'::public.app_role));
CREATE FUNCTION public.staff_monitoring_immutable() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN RAISE EXCEPTION 'Staff monitoring history is append-only'; END $$;
CREATE TRIGGER staff_monitoring_immutable BEFORE UPDATE OR DELETE ON public.staff_monitoring_events
 FOR EACH ROW EXECUTE FUNCTION public.staff_monitoring_immutable();
CREATE INDEX staff_monitoring_history ON public.staff_monitoring_events(staff_id,received_at DESC,id);
CREATE INDEX staff_monitoring_date ON public.staff_monitoring_events(received_at DESC,id);
