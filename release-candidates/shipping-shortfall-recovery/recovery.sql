-- Production switch-off. Keeps every record. Amounts already in Amounts Owed stay owed and keep being recovered.
UPDATE public.shipping_recovery_settings SET enabled = false, updated_at = now() WHERE id;
INSERT INTO public.shipping_recovery_settings_history(enabled, environment, dispute_window_hours, changed_by)
SELECT enabled, environment, dispute_window_hours, NULL FROM public.shipping_recovery_settings WHERE id;
ALTER TABLE public.shipping_shortfall_cases DISABLE TRIGGER shipping_shortfall_case_sync_debt;
REVOKE EXECUTE ON FUNCTION public.shipping_shortfall_debts_due(), public.shipping_shortfall_sync_debt(uuid, text) FROM service_role;
REVOKE EXECUTE ON FUNCTION public.set_shipping_recovery_settings(boolean, integer) FROM authenticated;
-- Nothing may stay held once recovery is off: every amount still held goes back to that seller's next earnings. Records are kept.
DO $$ DECLARE h record; _n bigint; BEGIN
  FOR h IN SELECT * FROM public.seller_shipping_holds WHERE applied_cents + released_cents < amount_cents ORDER BY created_at, id FOR UPDATE LOOP
    SELECT count(*) + 1 INTO _n FROM public.shipping_shortfall_debt_events e WHERE e.order_id = h.order_id AND e.environment = h.environment AND e.kind = 'hold_released';
    INSERT INTO public.seller_earnings_credits(seller_id, amount_cents, order_id, environment, reason, reference)
    VALUES (h.seller_id, h.amount_cents - h.applied_cents - h.released_cents, h.order_id, h.environment, 'Shipping amount held during the dispute time, released',
            'shipfall:' || h.order_id::text || ':' || h.environment || ':holdcredit:' || _n::text);
    INSERT INTO public.shipping_shortfall_debt_events(order_id, environment, seller_id, kind, amount_cents, reference)
    VALUES (h.order_id, h.environment, h.seller_id, 'hold_released', h.amount_cents - h.applied_cents - h.released_cents,
            'shipfall:' || h.order_id::text || ':' || h.environment || ':hold_released:' || _n::text);
    UPDATE public.seller_shipping_holds SET released_cents = amount_cents - applied_cents WHERE id = h.id;
  END LOOP; END $$;
