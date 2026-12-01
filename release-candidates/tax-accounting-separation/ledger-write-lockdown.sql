-- SEPARATE, NOT PART OF STAGE 1's MIGRATION. Needs its own approval.
-- Today any visitor can call log_platform_revenue() and add entries to the earnings ledger.
-- Only the server (service role) and trusted database functions need it.
REVOKE ALL ON FUNCTION public.log_platform_revenue(public.platform_revenue_kind, bigint, uuid, uuid, uuid, text, text, text, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.log_platform_revenue(public.platform_revenue_kind, bigint, uuid, uuid, uuid, text, text, text, text, jsonb) TO service_role;
