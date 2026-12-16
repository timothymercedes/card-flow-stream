-- Switch off: stops new entries, keeps every record.
DROP TRIGGER IF EXISTS zz_commission_adjustment_ledger ON public.seller_commission_adjustments;
