-- Rehearsal-only. Live row rules and guards on offers and bids, read (read-only) on Dec 8 2026.
ALTER TABLE public.offers ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Buyers create offers" ON public.offers FOR INSERT TO public WITH CHECK (auth.uid() = buyer_id);
CREATE POLICY "Offer participants view" ON public.offers FOR SELECT TO public USING (auth.uid() = buyer_id OR auth.uid() = seller_id);
CREATE POLICY "Sellers update offers" ON public.offers FOR UPDATE TO public USING (auth.uid() = seller_id);
ALTER TABLE public.listing_bids ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Auth users bid" ON public.listing_bids FOR INSERT TO public WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Listing bids visible unless blocked" ON public.listing_bids FOR SELECT TO anon, authenticated USING (true);
CREATE TRIGGER trg_bids_reject_closed BEFORE INSERT ON public.listing_bids FOR EACH ROW EXECUTE FUNCTION public.listing_reject_if_closed();
CREATE TRIGGER trg_check_listing_bid_allowed BEFORE INSERT OR UPDATE ON public.listing_bids FOR EACH ROW EXECUTE FUNCTION public.check_listing_bid_allowed();
CREATE TRIGGER trg_offers_reject_closed BEFORE INSERT ON public.offers FOR EACH ROW EXECUTE FUNCTION public.listing_reject_if_closed();
CREATE TRIGGER trg_check_offer_allowed BEFORE INSERT OR UPDATE ON public.offers FOR EACH ROW EXECUTE FUNCTION public.check_offer_allowed();
CREATE TRIGGER trg_validate_offer_amount BEFORE INSERT OR UPDATE ON public.offers FOR EACH ROW EXECUTE FUNCTION public.validate_offer_amount();
CREATE TRIGGER trg_listing_close_followups AFTER UPDATE ON public.listings FOR EACH ROW EXECUTE FUNCTION public.listing_close_followups();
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

-- Live row rules on giveaways, tips, insurance claims and the audit log, read (read-only) on Dec 8 2026.
ALTER TABLE public.giveaways ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Giveaways visible unless blocked" ON public.giveaways FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "Host creates giveaway" ON public.giveaways FOR INSERT TO public WITH CHECK (auth.uid() = seller_id AND EXISTS (SELECT 1 FROM public.live_streams ls WHERE ls.id = giveaways.stream_id AND ls.seller_id = auth.uid()));
CREATE POLICY "Host updates giveaway" ON public.giveaways FOR UPDATE TO public USING (auth.uid() = seller_id);
ALTER TABLE public.giveaway_entries ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Entrant or host views entries" ON public.giveaway_entries FOR SELECT TO authenticated USING (auth.uid() = user_id OR EXISTS (SELECT 1 FROM public.giveaways g WHERE g.id = giveaway_entries.giveaway_id AND g.seller_id = auth.uid()));
CREATE POLICY "Viewer self-enters open giveaway" ON public.giveaway_entries FOR INSERT TO public WITH CHECK (auth.uid() = user_id AND EXISTS (SELECT 1 FROM public.giveaways g WHERE g.id = giveaway_entries.giveaway_id AND g.status = 'open' AND auth.uid() <> g.seller_id AND g.eligibility = 'anyone'));
ALTER TABLE public.audit_log ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users insert own audit entries" ON public.audit_log FOR INSERT TO authenticated WITH CHECK (auth.uid() = actor_id);
CREATE POLICY "Users view own audit" ON public.audit_log FOR SELECT TO public USING (auth.uid() = actor_id);
ALTER TABLE public.stream_tips ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Buyers create own tips" ON public.stream_tips FOR INSERT TO public WITH CHECK (auth.uid() = buyer_id AND amount >= 2);
CREATE POLICY "Buyers update own tips" ON public.stream_tips FOR UPDATE TO public USING (auth.uid() = buyer_id);
CREATE POLICY "Tips viewable by participants and admins" ON public.stream_tips FOR SELECT TO authenticated USING (auth.uid() = buyer_id OR auth.uid() = seller_id);
ALTER TABLE public.insurance_claims ENABLE ROW LEVEL SECURITY;
CREATE POLICY claims_claimant_update_draft ON public.insurance_claims FOR UPDATE TO authenticated USING (claimant_user_id = auth.uid() AND status IN ('draft','submitted')) WITH CHECK (claimant_user_id = auth.uid());
CREATE POLICY claims_seller_insert ON public.insurance_claims FOR INSERT TO authenticated WITH CHECK (claimant_user_id = auth.uid() AND EXISTS (SELECT 1 FROM public.orders o WHERE o.id = insurance_claims.order_id AND o.seller_id = auth.uid()));
CREATE POLICY claims_seller_select ON public.insurance_claims FOR SELECT TO authenticated USING (claimant_user_id = auth.uid());
DROP TRIGGER IF EXISTS trg_claim_status_sync ON public.insurance_claims;
CREATE TRIGGER trg_claim_status_sync AFTER INSERT OR UPDATE OF status ON public.insurance_claims FOR EACH ROW EXECUTE FUNCTION public.sync_order_insurance_status();

-- Live row rules on the prize wheel, cancellation requests, receipts and staff roles, read (read-only) on Dec 8 2026.
ALTER TABLE public.spin_wheels ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Host creates wheel" ON public.spin_wheels FOR INSERT TO public WITH CHECK (auth.uid() = seller_id AND EXISTS (SELECT 1 FROM public.live_streams ls WHERE ls.id = spin_wheels.stream_id AND ls.seller_id = auth.uid()));
CREATE POLICY "Host or live viewers view wheel" ON public.spin_wheels FOR SELECT TO authenticated USING (auth.uid() = seller_id OR EXISTS (SELECT 1 FROM public.live_streams ls WHERE ls.id = spin_wheels.stream_id AND ls.status = 'live'));
CREATE POLICY "Host updates wheel" ON public.spin_wheels FOR UPDATE TO public USING (auth.uid() = seller_id);
CREATE POLICY "Viewer triggers allowed spin" ON public.spin_wheels FOR UPDATE TO authenticated USING (auth.uid() IS NOT NULL AND viewer_can_spin = true AND is_open = true AND is_spinning = false)
  WITH CHECK (auth.uid() IS NOT NULL AND viewer_can_spin = true AND is_open = true AND seller_id = (SELECT sw.seller_id FROM public.spin_wheels sw WHERE sw.id = spin_wheels.id));
DROP TRIGGER IF EXISTS trg_spin_wheels_restrict_viewer ON public.spin_wheels;
CREATE TRIGGER trg_spin_wheels_restrict_viewer BEFORE UPDATE ON public.spin_wheels FOR EACH ROW EXECUTE FUNCTION public.spin_wheels_restrict_viewer_update();
ALTER TABLE public.wheel_slots ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Host deletes slots" ON public.wheel_slots FOR DELETE TO public USING (EXISTS (SELECT 1 FROM public.spin_wheels w WHERE w.id = wheel_slots.wheel_id AND w.seller_id = auth.uid()));
CREATE POLICY "Host inserts slots" ON public.wheel_slots FOR INSERT TO public WITH CHECK (EXISTS (SELECT 1 FROM public.spin_wheels w WHERE w.id = wheel_slots.wheel_id AND w.seller_id = auth.uid()));
CREATE POLICY "Host updates slots" ON public.wheel_slots FOR UPDATE TO public USING (EXISTS (SELECT 1 FROM public.spin_wheels w WHERE w.id = wheel_slots.wheel_id AND w.seller_id = auth.uid()));
CREATE POLICY "Wheel slots follow wheel visibility" ON public.wheel_slots FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM public.spin_wheels w WHERE w.id = wheel_slots.wheel_id));
ALTER TABLE public.wheel_spins ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Host or participants view spins" ON public.wheel_spins FOR SELECT TO authenticated USING (auth.uid() = triggered_by_id OR auth.uid() = winner_id OR EXISTS (SELECT 1 FROM public.spin_wheels w WHERE w.id = wheel_spins.wheel_id AND w.seller_id = auth.uid()));
CREATE POLICY "Host records spin" ON public.wheel_spins FOR INSERT TO public WITH CHECK (EXISTS (SELECT 1 FROM public.spin_wheels w WHERE w.id = wheel_spins.wheel_id AND w.seller_id = auth.uid()));
ALTER TABLE public.order_cancellations ENABLE ROW LEVEL SECURITY;
CREATE POLICY participants_create_cancellation ON public.order_cancellations FOR INSERT TO public WITH CHECK (auth.uid() = requested_by AND EXISTS (SELECT 1 FROM public.orders o WHERE o.id = order_cancellations.order_id AND (o.buyer_id = auth.uid() OR o.seller_id = auth.uid())));
CREATE POLICY participants_update_cancellation ON public.order_cancellations FOR UPDATE TO public USING (EXISTS (SELECT 1 FROM public.orders o WHERE o.id = order_cancellations.order_id AND (o.buyer_id = auth.uid() OR o.seller_id = auth.uid())) OR public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'owner'::public.app_role));
CREATE POLICY participants_view_cancellations ON public.order_cancellations FOR SELECT TO public USING (EXISTS (SELECT 1 FROM public.orders o WHERE o.id = order_cancellations.order_id AND (o.buyer_id = auth.uid() OR o.seller_id = auth.uid())) OR public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'owner'::public.app_role) OR public.has_role(auth.uid(), 'moderator'::public.app_role) OR public.has_role(auth.uid(), 'support'::public.app_role));
DROP TRIGGER IF EXISTS trg_cancellations_trusted_seller ON public.order_cancellations;
CREATE TRIGGER trg_cancellations_trusted_seller AFTER INSERT OR UPDATE OF status ON public.order_cancellations FOR EACH ROW EXECUTE FUNCTION public.trg_reevaluate_trusted_seller();
DROP TRIGGER IF EXISTS trg_update_order_cancellations ON public.order_cancellations;
CREATE TRIGGER trg_update_order_cancellations BEFORE UPDATE ON public.order_cancellations FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
ALTER TABLE public.receipts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Receipt parties view" ON public.receipts FOR SELECT TO public USING (auth.uid() = buyer_id OR auth.uid() = seller_id);
CREATE POLICY "Sellers create receipts" ON public.receipts FOR INSERT TO authenticated WITH CHECK (auth.uid() = seller_id AND EXISTS (SELECT 1 FROM public.orders o WHERE o.seller_id = auth.uid() AND o.buyer_id = receipts.buyer_id));
DO $d$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.notifications'::regclass AND tgfoid = 'public.notifications_validate_insert'::regproc) THEN
    CREATE TRIGGER trg_notifications_validate BEFORE INSERT ON public.notifications FOR EACH ROW EXECUTE FUNCTION public.notifications_validate_insert();
  END IF;
END $d$;
