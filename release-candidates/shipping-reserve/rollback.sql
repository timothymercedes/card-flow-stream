-- Rehearsal only. Refuses to run once a Shipping Reserve withdrawal exists (production undo is recovery.sql, which keeps records).
DO $$ BEGIN
  IF current_setting('rehearsal.allow_destroy', true) IS DISTINCT FROM 'yes'
     AND (EXISTS (SELECT 1 FROM public.platform_payouts WHERE fund = 'shipping_reserve') OR EXISTS (SELECT 1 FROM public.shipping_reserve_settings_history)) THEN
    RAISE EXCEPTION 'shipping reserve records exist; use recovery.sql';
  END IF; END $$;
DROP FUNCTION IF EXISTS public.request_shipping_reserve_withdrawal(bigint, text, text), public.admin_shipping_reserve_position(),
  public.admin_shipping_reserve_entries(timestamptz, timestamptz), public.set_shipping_reserve_withdrawals(boolean);
DROP TABLE IF EXISTS public.shipping_reserve_settings_history, public.shipping_reserve_settings;
ALTER TABLE public.platform_payouts DROP CONSTRAINT IF EXISTS platform_payouts_fund_check;
ALTER TABLE public.platform_payouts DROP COLUMN IF EXISTS fund;
