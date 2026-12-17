-- Switch-off, not deletion: the functions go, the tables and every recorded decision and change stay for the record.
BEGIN;
DROP FUNCTION IF EXISTS public.tax_checkout_decision(text, boolean, integer, text, text, boolean);
DROP FUNCTION IF EXISTS public.owner_tax_register_set(text, jsonb);
DROP FUNCTION IF EXISTS public.owner_tax_nexus_progress();
COMMIT;
