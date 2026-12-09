-- REVIEW CANDIDATE ONLY. Seller-paid card processing in the order record (item 9).
-- The live check on paid orders requires commission + seller payout = item price. With seller-paid processing the
-- seller's payout is lower by the processing fee, so the check must count that fee. Orders that use the earlier
-- buyer-paid rule are checked exactly as before (their existing 2-cent allowance is not widened or reused):
-- seller-paid orders must balance to the exact cent. Everything else in the function is unchanged from the live copy.
CREATE OR REPLACE FUNCTION public.assert_order_payout_consistent() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  _subtotal numeric; _commission numeric; _payout numeric; _drift numeric; _tax numeric; _charged numeric; _seller_fee numeric;
BEGIN
  IF NEW.payment_status <> 'paid' THEN RETURN NEW; END IF;
  IF NEW.commission_amount IS NULL OR NEW.seller_payout_amount IS NULL THEN RETURN NEW; END IF;
  _subtotal := COALESCE(NEW.amount, 0) - COALESCE(NEW.shipping_amount, 0);
  _commission := COALESCE(NEW.commission_amount, 0);
  _payout := COALESCE(NEW.seller_payout_amount, 0);
  _tax := COALESCE(NEW.tax_cents, 0)::numeric / 100;
  _charged := COALESCE(NEW.final_charged_total_cents, 0)::numeric / 100;
  _seller_fee := CASE WHEN NEW.fee_split_mode = 'seller_absorbed' THEN COALESCE(NEW.seller_processing_fee_cents, 0)::numeric / 100 ELSE 0 END;
  IF _seller_fee < 0 OR _seller_fee > _subtotal THEN
    RAISE EXCEPTION 'order % seller processing fee (%) is outside the item price (%)', NEW.id, _seller_fee, _subtotal;
  END IF;
  -- Seller-paid orders must add up to the cent: no allowance that could hide a difference.
  IF NEW.fee_split_mode = 'seller_absorbed' AND round(_commission * 100) + round(_payout * 100) + COALESCE(NEW.seller_processing_fee_cents, 0) <> round(_subtotal * 100) THEN
    RAISE EXCEPTION 'order % payout inconsistent: item % cents is not commission % + payout % + seller fee % cents', NEW.id, round(_subtotal * 100), round(_commission * 100), round(_payout * 100), COALESCE(NEW.seller_processing_fee_cents, 0);
  END IF;
  _drift := ABS((_commission + _payout + _seller_fee) - _subtotal);
  IF _drift > 0.02 THEN
    RAISE EXCEPTION 'order % payout inconsistent: subtotal=% commission=% payout=% seller_fee=% drift=%', NEW.id, _subtotal, _commission, _payout, _seller_fee, _drift;
  END IF;
  IF _payout > _subtotal + 0.02 THEN RAISE EXCEPTION 'order % seller payout (%) exceeds subtotal (%)', NEW.id, _payout, _subtotal; END IF;
  IF _payout < 0 THEN RAISE EXCEPTION 'order % seller payout (%) is below zero', NEW.id, _payout; END IF;
  IF _tax > 0 AND COALESCE(NEW.tax_jurisdiction, '') = '' THEN RAISE EXCEPTION 'order % has tax without jurisdiction', NEW.id; END IF;
  IF _charged > 0 AND _charged + 0.02 < COALESCE(NEW.amount, 0) + _tax THEN
    RAISE EXCEPTION 'order % charged total (%) is below order amount plus tax (%)', NEW.id, _charged, COALESCE(NEW.amount, 0) + _tax;
  END IF;
  RETURN NEW;
END $function$;
