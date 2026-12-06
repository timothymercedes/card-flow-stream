-- Removes only what schema.sql added. Dropping history is destructive: export first, and run only with owner approval.
DROP FUNCTION IF EXISTS public.owner_staff_time_summary(timestamptz, timestamptz);
DROP FUNCTION IF EXISTS public.staff_monitoring_et_bounds(text, date);
DROP TABLE IF EXISTS public.staff_administrative_audit, public.staff_activity_heartbeats, public.staff_monitoring_sessions;
DROP FUNCTION IF EXISTS public.staff_monitoring_server_time();
DROP FUNCTION IF EXISTS public.staff_monitoring_immutable();
