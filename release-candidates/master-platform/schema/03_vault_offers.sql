-- REVIEW CANDIDATE ONLY. Offers on Vault items and on a whole eligible collection (item 6).
-- Three separate owner settings: who can see an item (existing), whether an item accepts offers (existing
-- accept_offers), and whether the owner accepts whole-collection offers (new, off by default). One never
-- switches on another. Accepting an offer reserves every included item together or not at all.
-- Payment for an accepted Vault offer is one ordinary unpaid order (schema/09), so tax, shipping, commission,
-- receipts and disputes use the existing Marketplace paths. Nothing here charges anyone.
CREATE TABLE public.vault_offer_settings (
  user_id uuid PRIMARY KEY,
  whole_vault_offers boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now());
GRANT SELECT ON public.vault_offer_settings TO anon;
GRANT SELECT, INSERT, UPDATE ON public.vault_offer_settings TO authenticated;
GRANT ALL ON public.vault_offer_settings TO service_role;
ALTER TABLE public.vault_offer_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owner manages own whole-collection offer setting" ON public.vault_offer_settings FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid())) WITH CHECK (user_id = (SELECT auth.uid()));
CREATE POLICY "People who can see a Vault see its whole-collection setting" ON public.vault_offer_settings FOR SELECT TO anon, authenticated
  USING (public.can_view_vault_owner(user_id, (SELECT auth.uid())));

ALTER TABLE public.vault_cards ADD COLUMN whole_offer_excluded boolean NOT NULL DEFAULT false;
ALTER TABLE public.vault_cards ADD COLUMN reserved_offer_id uuid;
GRANT SELECT (whole_offer_excluded, reserved_offer_id) ON public.vault_cards TO anon, authenticated;
GRANT UPDATE (whole_offer_excluded) ON public.vault_cards TO authenticated;
-- A reservation is set and cleared only by the offer functions, never from a browser.
CREATE FUNCTION public.vault_reserved_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.reserved_offer_id IS DISTINCT FROM OLD.reserved_offer_id AND current_user IN ('anon', 'authenticated') THEN
    RAISE EXCEPTION 'reservations are managed by PullBid Live' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER a_vault_reserved_guard BEFORE UPDATE OF reserved_offer_id ON public.vault_cards
  FOR EACH ROW EXECUTE FUNCTION public.vault_reserved_guard();

CREATE TABLE public.vault_offers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL, buyer_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('item', 'whole')),
  amount_cents bigint NOT NULL CHECK (amount_cents > 0 AND amount_cents <= 100000000),
  counter_cents bigint CHECK (counter_cents IS NULL OR (counter_cents > 0 AND counter_cents <= 100000000)),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'countered', 'accepted', 'declined', 'cancelled', 'expired')),
  turn text NOT NULL DEFAULT 'owner' CHECK (turn IN ('owner', 'buyer')),
  expires_at timestamptz NOT NULL,
  window_hours integer NOT NULL DEFAULT 24 CHECK (window_hours IN (1, 2, 6, 12, 24)),   -- the length the buyer chose; each counter restarts it
  accepted_at timestamptz,
  payment_due_at timestamptz,                               -- accepted offers: pay by this time or the items are released
  paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (owner_id <> buyer_id));
CREATE INDEX vault_offers_owner ON public.vault_offers (owner_id, status, created_at DESC);
CREATE INDEX vault_offers_buyer ON public.vault_offers (buyer_id, status, created_at DESC);
CREATE TABLE public.vault_offer_items (
  offer_id uuid NOT NULL REFERENCES public.vault_offers(id) ON DELETE CASCADE,
  card_id uuid NOT NULL REFERENCES public.vault_cards(id),
  card_name text NOT NULL,                                  -- the list the buyer was shown, kept as it was
  PRIMARY KEY (offer_id, card_id));
CREATE INDEX vault_offer_items_card ON public.vault_offer_items (card_id);
REVOKE ALL ON public.vault_offers, public.vault_offer_items FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.vault_offers, public.vault_offer_items TO authenticated;
GRANT ALL ON public.vault_offers, public.vault_offer_items TO service_role;
ALTER TABLE public.vault_offers ENABLE ROW LEVEL SECURITY; ALTER TABLE public.vault_offer_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Offer participants read their offers" ON public.vault_offers FOR SELECT TO authenticated
  USING (owner_id = (SELECT auth.uid()) OR buyer_id = (SELECT auth.uid()));
CREATE POLICY "Offer participants read the item list" ON public.vault_offer_items FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.vault_offers o WHERE o.id = offer_id AND (o.owner_id = (SELECT auth.uid()) OR o.buyer_id = (SELECT auth.uid()))));

CREATE FUNCTION public.vault_offer_card_ok(c public.vault_cards, _buyer uuid, _whole boolean) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce(c.accept_offers, false) AND NOT coalesce(c.is_sold, false) AND NOT coalesce(c.is_demo, false)
     AND c.reserved_offer_id IS NULL AND c.listed_listing_id IS NULL            -- a listed item takes offers on its listing
     AND (NOT _whole OR NOT c.whole_offer_excluded)
     AND public.vault_card_visible_to(c.user_id, c.visibility, _buyer)
     AND NOT EXISTS (SELECT 1 FROM public.trade_card_locks t WHERE t.vault_card_id = c.id)
     AND NOT EXISTS (SELECT 1 FROM public.auction_queue q WHERE q.vault_card_id = c.id AND q.status IN ('queued', 'running')) $$;
REVOKE ALL ON FUNCTION public.vault_offer_card_ok(public.vault_cards, uuid, boolean) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.vault_offer_notify(_user uuid, _body text, _link text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.notify_user(_user_id => _user, _type => 'offer', _category => 'bids', _body => _body, _link => _link);
EXCEPTION WHEN OTHERS THEN NULL;                              -- a failed notice never undoes an offer or a decision
END $$;
REVOKE ALL ON FUNCTION public.vault_offer_notify(uuid, text, text) FROM PUBLIC, anon, authenticated;

-- _card_id NULL = an offer for the owner's whole eligible collection.
CREATE FUNCTION public.create_vault_offer(_owner uuid, _card_id uuid, _amount_cents bigint, _hours integer DEFAULT 24) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE me uuid := auth.uid(); c public.vault_cards; ids uuid[]; names text[]; oid uuid; _kind text;
BEGIN
  IF me IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'sign_in'); END IF;
  IF me = _owner THEN RETURN jsonb_build_object('ok', false, 'reason', 'own_vault'); END IF;
  IF public.is_user_suspended(me) THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_allowed'); END IF;
  IF _amount_cents IS NULL OR _amount_cents <= 0 OR _amount_cents > 100000000 THEN RETURN jsonb_build_object('ok', false, 'reason', 'bad_amount'); END IF;
  IF _hours IS NULL OR _hours NOT IN (1, 2, 6, 12, 24) THEN RETURN jsonb_build_object('ok', false, 'reason', 'bad_duration'); END IF;   -- the same choices as Marketplace offers
  IF (SELECT count(*) FROM public.vault_offers o WHERE o.buyer_id = me AND o.status IN ('pending', 'countered') AND o.expires_at > now()) >= 10 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'too_many');             -- same limit as existing offers: 10 open at a time
  END IF;
  IF _card_id IS NOT NULL THEN
    _kind := 'item';
    SELECT v.* INTO c FROM public.vault_cards v WHERE v.id = _card_id AND v.user_id = _owner;
    IF NOT FOUND OR NOT public.vault_card_visible_to(c.user_id, c.visibility, me) THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_available'); END IF;
    IF c.listed_listing_id IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'use_listing', 'listing_id', c.listed_listing_id); END IF;
    IF NOT public.vault_offer_card_ok(c, me, false) THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_available'); END IF;
    IF EXISTS (SELECT 1 FROM public.vault_offers o JOIN public.vault_offer_items i ON i.offer_id = o.id
               WHERE o.buyer_id = me AND o.kind = 'item' AND i.card_id = _card_id AND o.status IN ('pending', 'countered') AND o.expires_at > now()) THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'already_offered');
    END IF;
    ids := ARRAY[c.id]; names := ARRAY[c.name];
  ELSE
    _kind := 'whole';
    IF NOT EXISTS (SELECT 1 FROM public.vault_offer_settings s WHERE s.user_id = _owner AND s.whole_vault_offers) THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'whole_not_enabled');
    END IF;
    IF EXISTS (SELECT 1 FROM public.vault_offers o WHERE o.buyer_id = me AND o.owner_id = _owner AND o.kind = 'whole' AND o.status IN ('pending', 'countered') AND o.expires_at > now()) THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'already_offered');
    END IF;
    SELECT array_agg(v.id ORDER BY v.name, v.id), array_agg(v.name ORDER BY v.name, v.id) INTO ids, names
      FROM public.vault_cards v WHERE v.user_id = _owner AND public.vault_offer_card_ok(v, me, true);
    IF ids IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'nothing_eligible'); END IF;
  END IF;
  INSERT INTO public.vault_offers(owner_id, buyer_id, kind, amount_cents, expires_at, window_hours) VALUES (_owner, me, _kind, _amount_cents, now() + make_interval(hours => _hours), _hours) RETURNING id INTO oid;
  INSERT INTO public.vault_offer_items(offer_id, card_id, card_name) SELECT oid, x.id, x.name FROM unnest(ids, names) AS x(id, name);
  PERFORM public.vault_offer_notify(_owner, CASE _kind WHEN 'whole' THEN 'New offer for your whole eligible collection (' || array_length(ids, 1) || ' items).' ELSE 'New offer on your Vault item: ' || left(names[1], 80) END, '/vault');
  RETURN jsonb_build_object('ok', true, 'offer_id', oid, 'kind', _kind, 'items', to_jsonb(names));
END $$;
REVOKE ALL ON FUNCTION public.create_vault_offer(uuid, uuid, bigint, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_vault_offer(uuid, uuid, bigint, integer) TO authenticated, service_role;

-- _action: accept | decline | cancel | counter. Owner and buyer take turns; a counter replaces the amount on the
-- table, restarts the length the buyer chose and holds nothing. Only an acceptance holds the items.
CREATE FUNCTION public.respond_vault_offer(_offer_id uuid, _action text, _amount_cents bigint DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE me uuid := auth.uid(); o public.vault_offers; is_owner boolean; bad text[]; final_cents bigint; r record;
BEGIN
  IF me IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'sign_in'); END IF;
  IF NOT EXISTS (SELECT 1 FROM public.vault_offers x WHERE x.id = _offer_id AND me IN (x.owner_id, x.buyer_id)) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_found');
  END IF;
  -- Locks are always taken in the same order (the items first, in a fixed order, then the offer), so two answers
  -- arriving together wait for each other instead of blocking each other forever.
  PERFORM 1 FROM public.vault_cards v WHERE v.id IN (SELECT i.card_id FROM public.vault_offer_items i WHERE i.offer_id = _offer_id) ORDER BY v.id FOR UPDATE;
  SELECT * INTO o FROM public.vault_offers WHERE id = _offer_id FOR UPDATE;
  is_owner := me = o.owner_id;
  IF o.status NOT IN ('pending', 'countered') THEN RETURN jsonb_build_object('ok', false, 'reason', 'closed', 'status', o.status); END IF;
  IF o.expires_at <= now() THEN
    UPDATE public.vault_offers SET status = 'expired', updated_at = now() WHERE id = o.id;
    RETURN jsonb_build_object('ok', false, 'reason', 'expired');
  END IF;
  IF _action = 'decline' AND is_owner THEN
    UPDATE public.vault_offers SET status = 'declined', updated_at = now() WHERE id = o.id;
    PERFORM public.vault_offer_notify(o.buyer_id, 'Your Vault offer was declined.', '/orders');
    RETURN jsonb_build_object('ok', true, 'status', 'declined');
  ELSIF _action IN ('cancel', 'decline') AND NOT is_owner THEN
    UPDATE public.vault_offers SET status = 'cancelled', updated_at = now() WHERE id = o.id;
    PERFORM public.vault_offer_notify(o.owner_id, 'A buyer withdrew their Vault offer.', '/vault');
    RETURN jsonb_build_object('ok', true, 'status', 'cancelled');
  ELSIF _action = 'counter' THEN
    IF (o.turn = 'owner') <> is_owner THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_your_turn'); END IF;
    IF _amount_cents IS NULL OR _amount_cents <= 0 OR _amount_cents > 100000000 THEN RETURN jsonb_build_object('ok', false, 'reason', 'bad_amount'); END IF;
    IF is_owner THEN
      IF _amount_cents <= o.amount_cents THEN RETURN jsonb_build_object('ok', false, 'reason', 'counter_must_be_higher'); END IF;
      UPDATE public.vault_offers SET counter_cents = _amount_cents, status = 'countered', turn = 'buyer', expires_at = now() + make_interval(hours => o.window_hours), updated_at = now() WHERE id = o.id;
      PERFORM public.vault_offer_notify(o.buyer_id, 'The owner sent a counteroffer of $' || to_char(_amount_cents / 100.0, 'FM999999990.00') || ' on your Vault offer. It expires in ' || o.window_hours || CASE WHEN o.window_hours = 1 THEN ' hour.' ELSE ' hours.' END || ' Accepting it holds the items for you and starts your payment window.', '/orders');
    ELSE
      IF _amount_cents <= o.amount_cents OR (o.counter_cents IS NOT NULL AND _amount_cents >= o.counter_cents) THEN RETURN jsonb_build_object('ok', false, 'reason', 'counter_out_of_range'); END IF;
      UPDATE public.vault_offers SET amount_cents = _amount_cents, counter_cents = NULL, status = 'countered', turn = 'owner', expires_at = now() + make_interval(hours => o.window_hours), updated_at = now() WHERE id = o.id;
      PERFORM public.vault_offer_notify(o.owner_id, 'The buyer answered your counteroffer with a new offer of $' || to_char(_amount_cents / 100.0, 'FM999999990.00') || '. It expires in ' || o.window_hours || CASE WHEN o.window_hours = 1 THEN ' hour.' ELSE ' hours.' END, '/vault');
    END IF;
    RETURN jsonb_build_object('ok', true, 'status', 'countered');
  ELSIF _action = 'accept' THEN
    IF (o.turn = 'owner') <> is_owner THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_your_turn'); END IF;
    IF NOT is_owner AND o.counter_cents IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'nothing_to_accept'); END IF;
    final_cents := CASE WHEN is_owner THEN o.amount_cents ELSE o.counter_cents END;
    -- Every included item is already locked; check them all: all are reserved together or none is.
    SELECT array_agg(i.card_name ORDER BY i.card_name) INTO bad FROM public.vault_offer_items i
      LEFT JOIN public.vault_cards v ON v.id = i.card_id
     WHERE i.offer_id = o.id AND (v.id IS NULL OR v.user_id <> o.owner_id OR NOT public.vault_offer_card_ok(v, o.buyer_id, o.kind = 'whole'));
    IF bad IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'items_changed', 'unavailable', to_jsonb(bad)); END IF;
    UPDATE public.vault_cards v SET reserved_offer_id = o.id WHERE v.id IN (SELECT i.card_id FROM public.vault_offer_items i WHERE i.offer_id = o.id);
    UPDATE public.vault_offers SET status = 'accepted', amount_cents = final_cents, counter_cents = NULL, accepted_at = now(), payment_due_at = now() + interval '30 minutes', updated_at = now() WHERE id = o.id;
    FOR r IN UPDATE public.vault_offers x SET status = 'declined', updated_at = now()
              WHERE x.id <> o.id AND x.status IN ('pending', 'countered')
                AND EXISTS (SELECT 1 FROM public.vault_offer_items a JOIN public.vault_offer_items b ON b.card_id = a.card_id WHERE a.offer_id = x.id AND b.offer_id = o.id)
              RETURNING x.buyer_id LOOP
      PERFORM public.vault_offer_notify(r.buyer_id, 'A Vault item in your offer is no longer available, so your offer was closed.', '/orders');
    END LOOP;
    PERFORM public.vault_offer_notify(CASE WHEN is_owner THEN o.buyer_id ELSE o.owner_id END, 'A Vault offer was accepted. The items are now held.', CASE WHEN is_owner THEN '/orders' ELSE '/vault' END);
    RETURN jsonb_build_object('ok', true, 'status', 'accepted', 'amount_cents', final_cents, 'pay_by', now() + interval '30 minutes');
  END IF;
  RETURN jsonb_build_object('ok', false, 'reason', 'unknown_action');
END $$;
REVOKE ALL ON FUNCTION public.respond_vault_offer(uuid, text, bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.respond_vault_offer(uuid, text, bigint) TO authenticated, service_role;

-- Releasing a held offer and taking its payment: schema/09_vault_offer_payment.sql.


-- Switching offers off for an item (or taking it out of whole-collection offers) closes offers still waiting on it
-- and tells those buyers. The item, its hearts and who can see it are untouched; accepted offers are untouched.
CREATE FUNCTION public.vault_offers_close_on_disable() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r record; off boolean := coalesce(OLD.accept_offers, false) AND NOT coalesce(NEW.accept_offers, false);
        excluded boolean := NEW.whole_offer_excluded AND NOT OLD.whole_offer_excluded;
BEGIN
  IF NOT off AND NOT excluded THEN RETURN NEW; END IF;
  FOR r IN UPDATE public.vault_offers o SET status = 'declined', updated_at = now()
            WHERE o.status IN ('pending', 'countered') AND (off OR o.kind = 'whole')
              AND EXISTS (SELECT 1 FROM public.vault_offer_items i WHERE i.offer_id = o.id AND i.card_id = NEW.id)
            RETURNING o.buyer_id LOOP
    PERFORM public.vault_offer_notify(r.buyer_id, 'The owner is no longer accepting offers on an item in your Vault offer, so the offer was closed.', '/orders');
  END LOOP;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.vault_offers_close_on_disable() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER trg_vault_offers_close_on_disable AFTER UPDATE OF accept_offers, whole_offer_excluded ON public.vault_cards
  FOR EACH ROW EXECUTE FUNCTION public.vault_offers_close_on_disable();

-- One order per accepted Vault offer; the link is written only by the server (guarded in schema/09).
ALTER TABLE public.orders ADD COLUMN vault_offer_id uuid REFERENCES public.vault_offers(id);
CREATE UNIQUE INDEX orders_one_per_vault_offer ON public.orders (vault_offer_id) WHERE vault_offer_id IS NOT NULL;
