-- Rehearsal-only. Mirrors the live row rules read (read-only) on Dec 8 2026 for the tables these candidates touch.
ALTER TABLE public.vault_cards ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Vault visible per owner setting" ON public.vault_cards FOR SELECT TO public USING (public.can_view_vault_owner(user_id, auth.uid()));
CREATE POLICY "Vault per-card privacy restriction" ON public.vault_cards AS RESTRICTIVE FOR SELECT TO anon, authenticated USING (user_id = auth.uid() OR public.social_audience_visible(user_id, visibility));
CREATE POLICY "Users update own vault" ON public.vault_cards FOR UPDATE TO public USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
ALTER TABLE public.platform_revenue ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owner read platform revenue" ON public.platform_revenue FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'owner'));
ALTER TABLE public.bazaar_orders ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Buyer or admin reads bazaar orders" ON public.bazaar_orders FOR SELECT TO authenticated USING (buyer_id = auth.uid() OR public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'owner'));
ALTER TABLE public.disputes ENABLE ROW LEVEL SECURITY;
DO $d$ BEGIN
  IF to_regprocedure('public.notifications_validate_insert()') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.notifications'::regclass AND NOT tgisinternal) THEN
    CREATE TRIGGER trg_notifications_validate BEFORE INSERT ON public.notifications FOR EACH ROW EXECUTE FUNCTION public.notifications_validate_insert();
  END IF;
END $d$;

-- Live guards on bids and offers (read Dec 8 2026) that the structure snapshot does not carry.
CREATE TRIGGER trg_bids_reject_closed BEFORE INSERT ON public.listing_bids FOR EACH ROW EXECUTE FUNCTION public.listing_reject_if_closed();
CREATE TRIGGER trg_offers_reject_closed BEFORE INSERT ON public.offers FOR EACH ROW EXECUTE FUNCTION public.listing_reject_if_closed();
CREATE TRIGGER trg_check_offer_allowed BEFORE INSERT OR UPDATE ON public.offers FOR EACH ROW EXECUTE FUNCTION public.check_offer_allowed();
CREATE TRIGGER trg_validate_offer_amount BEFORE INSERT OR UPDATE ON public.offers FOR EACH ROW EXECUTE FUNCTION public.validate_offer_amount();
-- The live accepted-offer release (migration 0143), copied unchanged.
CREATE OR REPLACE FUNCTION public.release_accepted_offer(_offer_id uuid, _buyer_id uuid, _reason text, _expected_intent text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $fn$
DECLARE _o public.offers%ROWTYPE; _l public.listings%ROWTYPE; _ord record; _removed int := 0;
BEGIN
  IF _reason NOT IN ('buyer_cancelled','expired') THEN RAISE EXCEPTION 'Unknown release reason'; END IF;
  IF _reason = 'buyer_cancelled' AND _buyer_id IS NULL THEN RAISE EXCEPTION 'A buyer is required to cancel'; END IF;
  SELECT * INTO _o FROM public.offers WHERE id = _offer_id;
  IF _o.id IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_found'); END IF;
  IF _buyer_id IS NOT NULL AND _o.buyer_id <> _buyer_id THEN RAISE EXCEPTION 'Only the buyer can cancel this offer' USING ERRCODE = '42501'; END IF;
  -- Same lock order as accepting an offer and as payment settlement (listing first), so they queue instead of colliding.
  SELECT * INTO _l FROM public.listings WHERE id = _o.listing_id FOR UPDATE;
  SELECT * INTO _o FROM public.offers WHERE id = _offer_id FOR UPDATE;
  IF _o.status <> 'accepted' THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_accepted'); END IF;
  IF _l.closed_at IS NULL OR _l.closed_by IS DISTINCT FROM 'offer' OR _l.closed_winner_id IS DISTINCT FROM _o.buyer_id THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_reserved');
  END IF;
  -- The timed release is refused inside the database too until the full 30 minutes have passed since the offer was accepted.
  IF _reason = 'expired' AND _l.closed_at > now() - interval '30 minutes' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_due');
  END IF;
  -- Every order this buyer has for the listing is locked and inspected before anything changes.
  FOR _ord IN SELECT id, payment_status, stripe_payment_intent_id FROM public.orders
               WHERE listing_id = _l.id AND buyer_id = _o.buyer_id FOR UPDATE LOOP
    IF _ord.payment_status <> 'awaiting_payment' THEN RETURN jsonb_build_object('ok', false, 'reason', 'already_paid'); END IF;
    IF _ord.stripe_payment_intent_id IS DISTINCT FROM _expected_intent THEN RETURN jsonb_build_object('ok', false, 'reason', 'payment_started'); END IF;
  END LOOP;
  DELETE FROM public.orders WHERE listing_id = _l.id AND buyer_id = _o.buyer_id AND payment_status = 'awaiting_payment';
  GET DIAGNOSTICS _removed = ROW_COUNT;
  UPDATE public.offers SET status = CASE WHEN _reason = 'expired' THEN 'expired' ELSE 'cancelled' END WHERE id = _o.id;
  -- Only the three "closed" markers change; price, description, photos and every other listing detail are untouched.
  UPDATE public.listings SET closed_at = NULL, closed_by = NULL, closed_winner_id = NULL,
    auction_status = CASE WHEN is_auction AND auction_status = 'sold_early'
                          THEN CASE WHEN auction_ends_at IS NULL OR auction_ends_at > now() THEN 'active' ELSE 'ended' END
                          ELSE auction_status END
   WHERE id = _l.id;
  BEGIN -- alerts can never undo the release
    PERFORM public.notify_user(_user_id => _o.buyer_id, _type => 'offer', _category => 'marketplace',
      _body => format(CASE WHEN _reason = 'expired' THEN 'Your accepted offer on "%s" expired because it was not paid in time. You were not charged.'
                           ELSE 'You cancelled your accepted offer on "%s". You were not charged.' END, _l.title),
      _link => '/market/' || _l.id::text);
    PERFORM public.notify_user(_user_id => _l.seller_id, _type => 'offer', _category => 'marketplace',
      _body => format(CASE WHEN _reason = 'expired' THEN 'The buyer did not pay the accepted offer on "%s" in time. Your listing is back on the Marketplace at its original price.'
                           ELSE 'The buyer cancelled their accepted offer on "%s". Your listing is back on the Marketplace at its original price.' END, _l.title),
      _link => '/market/' || _l.id::text);
  EXCEPTION WHEN OTHERS THEN NULL; END;
  RETURN jsonb_build_object('ok', true, 'listing_id', _l.id, 'orders_removed', _removed);
END $fn$;
REVOKE ALL ON FUNCTION public.release_accepted_offer(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.release_accepted_offer(uuid, uuid, text, text) TO service_role;
CREATE POLICY "Users add own vault" ON public.vault_cards FOR INSERT TO public WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users delete own vault" ON public.vault_cards FOR DELETE TO public USING (auth.uid() = user_id);
-- Live trade item rules (read-only copy, Dec 8 2026) so the trade value privacy candidate is rehearsed against them.
ALTER TABLE public.trade_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Trade item participants view" ON public.trade_items FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM public.trades t WHERE t.id = trade_items.trade_id AND (t.from_user = auth.uid() OR t.to_user = auth.uid())));
CREATE POLICY trade_items_staff_read ON public.trade_items FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'owner'::public.app_role) OR public.has_role(auth.uid(), 'admin'::public.app_role));
CREATE POLICY "Workflow writes only INSERT" ON public.trade_items AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (false);
CREATE POLICY "Trade item participants insert" ON public.trade_items FOR INSERT TO authenticated WITH CHECK (EXISTS (SELECT 1 FROM public.trades t WHERE t.id = trade_items.trade_id AND (t.from_user = auth.uid() OR t.to_user = auth.uid())));
-- Live trade-lock closing of a listing (function is in the snapshot; the trigger is not).
DO $d$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.trade_card_locks'::regclass AND tgfoid = 'public.listing_close_on_trade_lock()'::regprocedure) THEN
    CREATE TRIGGER trg_listing_close_on_trade_lock AFTER INSERT ON public.trade_card_locks FOR EACH ROW EXECUTE FUNCTION public.listing_close_on_trade_lock();
  END IF;
END $d$;
