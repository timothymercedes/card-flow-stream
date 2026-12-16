-- Commission credits and debits (an approved VIP credit, a manual correction) reach the company revenue ledger once each.
-- A credit to a seller lowers company revenue by the same cents; a debit raises it. Keyed by the adjustment, so it cannot repeat.
-- The adjustment record itself stays append-only and is not changed here. This does NOT make a credit withdrawable:
-- seller withdrawals are still matched to orders only (see release-candidates/AGENTS.md).
CREATE OR REPLACE FUNCTION public.commission_adjustment_ledger() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  BEGIN
    INSERT INTO public.platform_revenue(kind, amount_cents, seller_id, order_id, stripe_event_id, notes, meta)
    VALUES ('adjustment', -NEW.amount_cents, NEW.seller_id, NEW.order_id, 'commission-adjustment:' || NEW.id::text,
            CASE WHEN NEW.adjustment_type = 'vip_credit' THEN 'VIP weekly commission credit (flat 5% for the approved week)' ELSE 'Seller commission adjustment' END,
            jsonb_build_object('source', 'seller_commission_adjustment', 'adjustment_type', NEW.adjustment_type, 'review_id', NEW.review_id))
    ON CONFLICT (stripe_event_id) DO NOTHING;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'commission adjustment % not written to the revenue ledger: %', NEW.id, SQLERRM;
  END;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.commission_adjustment_ledger() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS zz_commission_adjustment_ledger ON public.seller_commission_adjustments;
CREATE TRIGGER zz_commission_adjustment_ledger AFTER INSERT ON public.seller_commission_adjustments
  FOR EACH ROW EXECUTE FUNCTION public.commission_adjustment_ledger();
