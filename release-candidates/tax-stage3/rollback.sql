-- Rollback of Tax Stage 3 storage. Refuses while any LIVE tax breakdown or any seller tax
-- identity is on record (those are tax records that must be exported first); sandbox-only
-- data does not block it.
BEGIN;
DO $$ BEGIN
  IF to_regclass('public.order_tax_calculations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM public.order_tax_calculations WHERE environment = 'live') THEN
      RAISE EXCEPTION 'rollback refused: live order tax records exist; export them first';
    END IF;
  END IF;
  IF to_regclass('public.seller_tax_identities') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM public.seller_tax_identities) THEN
      RAISE EXCEPTION 'rollback refused: seller tax identities exist; export them first';
    END IF;
  END IF;
END $$;
DROP FUNCTION IF EXISTS public.set_seller_tax_identity_status(uuid, text);
DROP FUNCTION IF EXISTS public.submit_seller_tax_identity(uuid, text, text, text, text, text, text, text, text, timestamptz);
DROP FUNCTION IF EXISTS public.record_order_tax_breakdown(uuid, text, text, text, text, text, bigint, bigint, bigint, jsonb);
DROP TABLE IF EXISTS public.seller_tax_identity_history;
DROP TABLE IF EXISTS public.seller_tax_identities;
DROP TABLE IF EXISTS public.order_tax_lines;
DROP TABLE IF EXISTS public.order_tax_calculations;
DROP FUNCTION IF EXISTS public.order_tax_records_are_permanent();
COMMIT;
