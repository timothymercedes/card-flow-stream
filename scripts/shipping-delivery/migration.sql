-- Owner-approved Dec 1, 2026; additive, no backfill or existing-order repricing.
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS delivery_choice jsonb;
COMMENT ON COLUMN public.orders.delivery_choice IS 'Signed server delivery quote and selected option; checkout verifies buyer, cart fingerprint and expiry before using it. Existing orders retain their original delivery behavior.';
