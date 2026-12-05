-- Restores the grants exactly as read from the live database on Dec 5 2026 (before the candidate).
BEGIN;
GRANT EXECUTE ON FUNCTION public.release_order_funds(uuid, text) TO PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.notify_user(uuid, text, text, text, text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.log_account_event(uuid, audit_event_type, text, audit_severity, jsonb, uuid, uuid, uuid, text, uuid, uuid, uuid, uuid) TO PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.record_buyer_risk_signal(uuid, text, text, uuid, uuid, jsonb) TO PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.refresh_seller_shipping_analytics() TO PUBLIC, anon, authenticated, service_role;
COMMIT;
