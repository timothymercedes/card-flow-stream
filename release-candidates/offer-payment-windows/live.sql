-- RETIRED: Owner approved active-show-only Live payments Dec 25 2026 20:28 UTC.
-- This old file must never reinstate a grace period. Use ../live-active-payment/schema.sql.
DO $$ BEGIN RAISE EXCEPTION 'Retired Live grace-period candidate; use live-active-payment'; END $$;
