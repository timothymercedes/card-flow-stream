-- Local Pickup: the seller's commission reaches the company revenue ledger once per paid pickup, and the part that
-- belongs to refunded merchandise is taken back once per refund. Applies after local-pickup-protection.
-- The 2% protection fee is NOT touched here: it keeps its own record in the Verification Fund (Owner, Dec 11 2026).
-- Real payments are always recorded. Test payments are recorded only where the register below says so (a draft or
-- team copy with its own data); the app's own database has no row, so a test payment there never reaches the Owner's ledger.
-- Each entry is keyed, so replays and retries add nothing. A failure never blocks a payment or a refund; the nightly
-- check reports a missing entry.
CREATE TABLE IF NOT EXISTS public.test_ledger_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  record_test_payments boolean NOT NULL DEFAULT false
);
ALTER TABLE public.test_ledger_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.test_ledger_settings FROM anon, authenticated;
GRANT ALL ON public.test_ledger_settings TO service_role;
COMMENT ON TABLE public.test_ledger_settings IS 'Service-only. A row with record_test_payments = true exists only in isolated test databases.';

CREATE OR REPLACE FUNCTION public.pickup_commission_ledger() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _before bigint; _after bigint; _delta bigint;
BEGIN
  IF NEW.environment IS DISTINCT FROM 'live'
     AND NOT COALESCE((SELECT record_test_payments FROM public.test_ledger_settings LIMIT 1), false) THEN
    RETURN NEW;
  END IF;
  BEGIN
    IF NEW.status = 'paid' AND OLD.status IS DISTINCT FROM 'paid' AND COALESCE(NEW.commission_cents, 0) > 0 THEN
      INSERT INTO public.platform_revenue(kind, amount_cents, seller_id, buyer_id, order_id, stripe_payment_intent_id, stripe_event_id, notes, meta)
      VALUES ('marketplace_commission', NEW.commission_cents, NEW.seller_id, NEW.buyer_id, NEW.order_id, NEW.payment_reference,
              'pickup-commission:' || NEW.order_id::text, 'Local Pickup seller commission',
              jsonb_build_object('source', 'local_pickup', 'environment', NEW.environment, 'merchandise_cents', NEW.merchandise_cents))
      ON CONFLICT (stripe_event_id) DO NOTHING;
    END IF;
    IF NEW.status = 'paid' AND COALESCE(NEW.commission_cents, 0) > 0 AND NEW.merchandise_cents > 0
       AND NEW.refunded_merchandise_cents > OLD.refunded_merchandise_cents THEN
      -- Cumulative share of the commission that belongs to refunded merchandise, in whole cents; the last cent goes with the last refund.
      _before := (NEW.commission_cents * OLD.refunded_merchandise_cents) / NEW.merchandise_cents;
      _after  := (NEW.commission_cents * NEW.refunded_merchandise_cents) / NEW.merchandise_cents;
      _delta := _after - _before;
      IF _delta > 0 THEN
        INSERT INTO public.platform_revenue(kind, amount_cents, seller_id, buyer_id, order_id, stripe_payment_intent_id, stripe_event_id, notes, meta)
        VALUES ('refund_loss', -_delta, NEW.seller_id, NEW.buyer_id, NEW.order_id, NEW.payment_reference,
                'pickup-commission-refund:' || NEW.order_id::text || ':' || NEW.refunded_merchandise_cents::text,
                'Local Pickup commission returned with refunded merchandise',
                jsonb_build_object('source', 'local_pickup', 'environment', NEW.environment, 'refunded_merchandise_cents', NEW.refunded_merchandise_cents))
        ON CONFLICT (stripe_event_id) DO NOTHING;
      END IF;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'pickup commission ledger entry not written for order %: %', NEW.order_id, SQLERRM;
  END;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.pickup_commission_ledger() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS zz_pickup_commission_ledger ON public.pickup_checkouts;
CREATE TRIGGER zz_pickup_commission_ledger AFTER UPDATE ON public.pickup_checkouts
  FOR EACH ROW EXECUTE FUNCTION public.pickup_commission_ledger();
