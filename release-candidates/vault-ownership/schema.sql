-- Vault ownership after a paid purchase (review candidate).
-- When an order is paid, the buyer receives one private Vault item per unit bought, on every sales channel that
-- uses the orders table (Marketplace, accepted offers, Vault offers, PB Hub, live shows). Until delivery is
-- confirmed the item is restricted: it cannot be made public, listed, offered or traded. Delivery lifts the
-- restriction; a refund or cancellation before delivery withdraws the item (the record is kept).
-- Safety: the step runs after every existing payment step and swallows its own failure, so it can never refuse,
-- delay or change a payment, an order or a payout. It adds one table, three functions and three triggers and
-- replaces nothing that is live.

CREATE TABLE public.vault_acquisitions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL,
  unit integer NOT NULL CHECK (unit >= 1),
  buyer_id uuid NOT NULL,
  seller_id uuid,
  card_id uuid NOT NULL UNIQUE,
  source_card_id uuid,
  state text NOT NULL DEFAULT 'awaiting_delivery' CHECK (state IN ('awaiting_delivery', 'owned', 'reversed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  settled_at timestamptz,
  CONSTRAINT vault_acquisitions_order_unit UNIQUE (order_id, unit));
CREATE INDEX vault_acquisitions_buyer ON public.vault_acquisitions (buyer_id, state);
REVOKE ALL ON public.vault_acquisitions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.vault_acquisitions TO authenticated;
GRANT ALL ON public.vault_acquisitions TO service_role;
ALTER TABLE public.vault_acquisitions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Buyers read their own incoming items" ON public.vault_acquisitions FOR SELECT TO authenticated
  USING (buyer_id = (SELECT auth.uid()));

CREATE FUNCTION public.order_vault_ownership() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE l record; src record; n integer; u integer; cid uuid; delivered boolean; from_text text;
BEGIN
  BEGIN
    IF NEW.buyer_id IS NULL THEN RETURN NULL; END IF;
    delivered := NEW.status = 'delivered' OR NEW.delivered_at IS NOT NULL OR NEW.carrier_delivered_at IS NOT NULL OR NEW.buyer_received_at IS NOT NULL;
    from_text := 'PullBid Live order ' || coalesce(NEW.order_number, left(NEW.id::text, 8));

    -- Paid: one item per unit, once per order (a repeated payment notice finds the earlier items and adds nothing).
    IF NEW.payment_status = 'paid' AND (TG_OP = 'INSERT' OR OLD.payment_status IS DISTINCT FROM 'paid')
       AND NEW.status IS DISTINCT FROM 'cancelled'
       AND NOT EXISTS (SELECT 1 FROM public.vault_acquisitions a WHERE a.order_id = NEW.id) THEN
      IF NEW.vault_offer_id IS NOT NULL THEN
        -- A Vault offer: exactly the items the offer sold. Nothing when the payment arrived after the hold was lost.
        SELECT count(*) INTO n FROM public.vault_offer_items i JOIN public.vault_offers o ON o.id = i.offer_id
          JOIN public.vault_cards v ON v.id = i.card_id WHERE i.offer_id = NEW.vault_offer_id AND o.paid_at IS NOT NULL AND coalesce(v.is_sold, false);
        u := 0;
        FOR src IN SELECT v.* FROM public.vault_offer_items i JOIN public.vault_offers o ON o.id = i.offer_id
            JOIN public.vault_cards v ON v.id = i.card_id
            WHERE i.offer_id = NEW.vault_offer_id AND o.paid_at IS NOT NULL AND coalesce(v.is_sold, false) ORDER BY v.id LOOP
          u := u + 1;
          INSERT INTO public.vault_cards(user_id, name, image_url, back_image_url, category, condition, tcg_number, tcg_set, tcg_year, language, rarity, variant,
              is_sealed, is_graded, grader, grade, card_identity_id, master_identity_id, visibility, purchase_price, purchase_date, purchased_from)
          VALUES (NEW.buyer_id, src.name, src.image_url, src.back_image_url, src.category, src.condition, src.tcg_number, src.tcg_set, src.tcg_year, src.language, src.rarity, src.variant,
              coalesce(src.is_sealed, false), coalesce(src.is_graded, false), src.grader, src.grade, src.card_identity_id, src.master_identity_id, 'private',
              round(NEW.amount / greatest(n, 1), 2), current_date, from_text)
          RETURNING id INTO cid;
          INSERT INTO public.vault_acquisitions(order_id, unit, buyer_id, seller_id, card_id, source_card_id, state, settled_at)
          VALUES (NEW.id, u, NEW.buyer_id, NEW.seller_id, cid, src.id, CASE WHEN delivered THEN 'owned' ELSE 'awaiting_delivery' END, CASE WHEN delivered THEN now() END);
        END LOOP;
      ELSE
        SELECT * INTO l FROM public.listings WHERE id = NEW.listing_id;
        SELECT * INTO src FROM public.vault_cards WHERE id = l.vault_card_id;   -- the seller's Vault item, when the listing came from one
        n := least(greatest(coalesce(NEW.quantity, 1), 1), 50);
        FOR u IN 1..n LOOP
          INSERT INTO public.vault_cards(user_id, name, image_url, back_image_url, category, condition, tcg_number, tcg_set, tcg_year, language, rarity, variant,
              is_sealed, is_graded, grader, grade, card_identity_id, master_identity_id, visibility, purchase_price, purchase_date, purchased_from)
          VALUES (NEW.buyer_id, coalesce(nullif(NEW.title, ''), l.title, 'Purchased item'), coalesce(NEW.item_image_url, l.image_url), l.back_image_url,
              coalesce(l.category, src.category), coalesce(NEW.condition, l.condition), l.tcg_number, l.tcg_set, l.tcg_year, src.language, src.rarity, src.variant,
              coalesce(src.is_sealed, false), coalesce(src.is_graded, false), src.grader, src.grade, src.card_identity_id, src.master_identity_id,
              'private', round(NEW.amount / n, 2), current_date, from_text)
          RETURNING id INTO cid;
          INSERT INTO public.vault_acquisitions(order_id, unit, buyer_id, seller_id, card_id, source_card_id, state, settled_at)
          VALUES (NEW.id, u, NEW.buyer_id, NEW.seller_id, cid, l.vault_card_id, CASE WHEN delivered THEN 'owned' ELSE 'awaiting_delivery' END, CASE WHEN delivered THEN now() END);
        END LOOP;
      END IF;
    END IF;

    IF TG_OP = 'UPDATE' THEN
      IF delivered THEN
        -- Delivery confirmed: the restriction ends and the item follows the member's own Vault setting.
        WITH done AS (UPDATE public.vault_acquisitions SET state = 'owned', settled_at = now() WHERE order_id = NEW.id AND state = 'awaiting_delivery' RETURNING card_id)
        UPDATE public.vault_cards v SET visibility = 'public' FROM done WHERE v.id = done.card_id;
      ELSIF (NEW.payment_status IN ('refunded', 'chargeback') AND OLD.payment_status IS DISTINCT FROM NEW.payment_status)
         OR (NEW.status = 'cancelled' AND OLD.status IS DISTINCT FROM 'cancelled') THEN
        -- Refunded or cancelled before delivery: the buyer never received it, so the item is withdrawn. The record stays.
        WITH undone AS (UPDATE public.vault_acquisitions SET state = 'reversed', settled_at = now() WHERE order_id = NEW.id AND state = 'awaiting_delivery' RETURNING card_id)
        UPDATE public.vault_cards v SET status = 'reversed', visibility = 'private', accept_offers = false, accept_trades = false, collection_only = true FROM undone WHERE v.id = undone.card_id;
      END IF;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'order_vault_ownership skipped for order %: %', NEW.id, SQLERRM;   -- never blocks a payment or an order change
  END;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.order_vault_ownership() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER zzzz_order_vault_ownership AFTER INSERT OR UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION public.order_vault_ownership();

-- An item that is still on its way (or was withdrawn) stays private and cannot be offered, traded or listed by a
-- browser. Bulk changes simply leave it as it is instead of failing, so "select all" keeps working.
CREATE FUNCTION public.vault_incoming_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  -- Decided by who is running the change: a browser is held back; settlement steps and the service pass.
  IF current_user NOT IN ('authenticated', 'anon') THEN RETURN NEW; END IF;
  IF EXISTS (SELECT 1 FROM public.vault_acquisitions a WHERE a.card_id = OLD.id AND a.state IN ('awaiting_delivery', 'reversed')) THEN
    NEW.visibility := 'private'; NEW.accept_offers := false; NEW.accept_trades := false; NEW.status := OLD.status;
    IF NEW.listed_listing_id IS DISTINCT FROM OLD.listed_listing_id THEN
      RAISE EXCEPTION 'This item is on its way to you. You can list it once delivery is confirmed.' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER a_vault_incoming_guard BEFORE UPDATE ON public.vault_cards FOR EACH ROW EXECUTE FUNCTION public.vault_incoming_guard();

CREATE FUNCTION public.listing_incoming_vault_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.vault_card_id IS NULL OR (TG_OP = 'UPDATE' AND NEW.vault_card_id IS NOT DISTINCT FROM OLD.vault_card_id) THEN RETURN NEW; END IF;
  IF EXISTS (SELECT 1 FROM public.vault_acquisitions a WHERE a.card_id = NEW.vault_card_id AND a.state IN ('awaiting_delivery', 'reversed')) THEN
    RAISE EXCEPTION 'This item is on its way to you. You can list it once delivery is confirmed.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER a_listing_incoming_vault_guard BEFORE INSERT OR UPDATE ON public.listings FOR EACH ROW EXECUTE FUNCTION public.listing_incoming_vault_guard();
