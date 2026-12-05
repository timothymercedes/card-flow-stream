-- CANDIDATE — NOT APPLIED. Needs the owner's separate approval before it touches the shared database.
-- Removes direct browser/visitor access to four internal database actions that have no caller check.
-- Every in-database caller is SECURITY DEFINER (runs as the owner) and every app caller uses the
-- server credential, so nothing in the app calls these as anon/authenticated.
BEGIN;
REVOKE EXECUTE ON FUNCTION public.release_order_funds(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.notify_user(uuid, text, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.log_account_event(uuid, audit_event_type, text, audit_severity, jsonb, uuid, uuid, uuid, text, uuid, uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.record_buyer_risk_signal(uuid, text, text, uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.refresh_seller_shipping_analytics() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.release_order_funds(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.notify_user(uuid, text, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.log_account_event(uuid, audit_event_type, text, audit_severity, jsonb, uuid, uuid, uuid, text, uuid, uuid, uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_buyer_risk_signal(uuid, text, text, uuid, uuid, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.refresh_seller_shipping_analytics() TO service_role;
COMMIT;
