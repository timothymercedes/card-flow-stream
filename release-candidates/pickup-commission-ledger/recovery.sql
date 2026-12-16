-- Switch off: stops new entries, keeps every record.
DROP TRIGGER IF EXISTS zz_pickup_commission_ledger ON public.pickup_checkouts;
