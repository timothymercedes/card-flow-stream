-- Founder Program: production switch-off. Keeps every record (founders, referrals, sales, ledger, agreements, reports, audit).
-- Turns every part off through the settings row, so the history shows who and why, and removes the three event hooks so
-- order and commission changes do no Founder work at all. Undo with recovery-undo.sql.
UPDATE public.founder_program_settings SET enrollment_open = false, referrals_enabled = false, earnings_enabled = false, payouts_enabled = false, spins_enabled = false,
  seller_bonus_enabled = false, buyer_credit_enabled = false, update_reason = 'recovery: program switched off';
ALTER TABLE public.orders DISABLE TRIGGER zzzzz_founder_order_event;
ALTER TABLE public.seller_commission_allocations DISABLE TRIGGER zz_founder_commission_event;
ALTER TABLE public.seller_commission_adjustments DISABLE TRIGGER zz_founder_commission_event;
