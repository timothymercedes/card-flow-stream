-- Reverses recovery.sql: run schema.sql again (it is safe to repeat), then:
GRANT EXECUTE ON FUNCTION public.account_deactivate(uuid, text) TO service_role;
