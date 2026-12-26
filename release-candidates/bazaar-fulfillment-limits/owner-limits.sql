-- The Owner's initial limits (Dec 26 2026). Data only; switches nothing on or off.
UPDATE public.bazaar_fulfillment_control SET per_order_limit_cents = 15000, daily_limit_cents = 200000, max_cost_increase_bps = 500,
  max_cost_increase_cents = 200, min_profit_cents = 100, min_profit_bps = 1000, updated_at = now() WHERE id = true;
INSERT INTO public.bazaar_fulfillment_control_history(action, snapshot, note, changed_by)
SELECT 'settings', to_jsonb(c), 'Set at the Owner''s instruction of Dec 26 2026: $150 per order, $2,000 per 24 hours, supplier price increase up to 5% and at most $2, profit at least 10% and at least $1. Automatic buying was not switched on by this.', '00000000-0000-0000-0000-000000000000'
FROM public.bazaar_fulfillment_control c WHERE c.id = true;
