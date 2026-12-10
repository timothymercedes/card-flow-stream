-- PRODUCTION SWITCH-OFF. Keeps every record. No new pickup can start; already-paid pickups can finish.
-- Reverse with recovery-undo.sql.
UPDATE public.pickup_protection_settings SET enabled = false, updated_at = now();
REVOKE ALL ON FUNCTION public.pickup_begin(uuid, bigint, bigint, text, timestamptz) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.register_pickup_order(uuid) FROM PUBLIC, anon, authenticated, service_role;
