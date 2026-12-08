-- REVIEW CANDIDATE ONLY. Not a migration; never applied automatically and never imported by application code.
-- Refunded Vault items (owner rule, Dec 8 2026). A fully refunded or cancelled Vault sale does NOT put the item
-- back by itself. Each sold item gets a case:
--   restored automatically  — only when the order was cancelled before anything was shipped;
--   pending                 — in every other case, until staff record what happened to the item;
--   restored by staff       — seller kept the item, or the item was returned and its receipt verified;
--   not restored            — lost, destroyed, never returned, or the buyer kept it.
-- A restored item comes back switched off for sale, offers and trade; the owner turns those on again themselves.
-- Orders, refunds, offers and negotiation history are never changed by this; cases are permanent.
CREATE TABLE public.vault_restore_cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid NOT NULL, vault_offer_id uuid, card_id uuid NOT NULL,
  owner_id uuid NOT NULL, buyer_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'restored', 'not_restored')),
  basis text CHECK (basis IN ('cancelled_before_shipment', 'seller_retained', 'returned_verified', 'lost', 'destroyed', 'unreturned', 'buyer_retained')),
  decided_by uuid, decided_at timestamptz, note text, created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (order_id, card_id),
  CHECK ((status = 'pending' AND basis IS NULL) OR (status = 'restored' AND basis IN ('cancelled_before_shipment', 'seller_retained', 'returned_verified'))
      OR (status = 'not_restored' AND basis IN ('lost', 'destroyed', 'unreturned', 'buyer_retained')))
);
CREATE INDEX vault_restore_cases_pending ON public.vault_restore_cases(created_at) WHERE status = 'pending';
REVOKE ALL ON public.vault_restore_cases FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.vault_restore_cases TO authenticated;
GRANT ALL ON public.vault_restore_cases TO service_role;
ALTER TABLE public.vault_restore_cases ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owner, buyer or staff reads restore cases" ON public.vault_restore_cases FOR SELECT TO authenticated
  USING (owner_id = (SELECT auth.uid()) OR buyer_id = (SELECT auth.uid()) OR public.has_role((SELECT auth.uid()), 'admin'::public.app_role) OR public.has_role((SELECT auth.uid()), 'owner'::public.app_role));

CREATE FUNCTION public.vault_restore_block_change() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Restore cases are permanent' USING ERRCODE = '42501'; END IF;
  IF OLD.status <> 'pending' OR NEW.order_id <> OLD.order_id OR NEW.card_id <> OLD.card_id OR NEW.owner_id <> OLD.owner_id OR NEW.buyer_id <> OLD.buyer_id THEN
    RAISE EXCEPTION 'A decided restore case cannot be changed' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER a_vault_restore_block_change BEFORE UPDATE OR DELETE ON public.vault_restore_cases FOR EACH ROW EXECUTE FUNCTION public.vault_restore_block_change();

-- Puts one sold item back in its owner's Vault, never for sale, offers or trade.
CREATE FUNCTION public.vault_restore_apply(_card_id uuid, _owner_id uuid) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE n integer;
BEGIN
  UPDATE public.vault_cards SET is_sold = false, status = 'available', sold_at = NULL, reserved_offer_id = NULL, listed_listing_id = NULL,
    accept_offers = false, accept_trades = false, trade_plus_cash = false, whole_offer_excluded = true
   WHERE id = _card_id AND user_id = _owner_id AND coalesce(is_sold, false);
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n = 1;
END $$;

-- A paid Vault sale that is fully refunded or cancelled opens one case per item.
CREATE FUNCTION public.vault_restore_open_cases() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE o public.vault_offers; i record; unshipped boolean; cid uuid;
BEGIN
  IF NEW.vault_offer_id IS NULL THEN RETURN NULL; END IF;
  IF NOT ((NEW.payment_status = 'refunded' AND OLD.payment_status IS DISTINCT FROM 'refunded')
       OR (NEW.status = 'cancelled' AND OLD.status IS DISTINCT FROM 'cancelled')) THEN RETURN NULL; END IF;
  SELECT * INTO o FROM public.vault_offers WHERE id = NEW.vault_offer_id;
  IF o.paid_at IS NULL THEN RETURN NULL; END IF;                 -- never paid: the items were only held, and 09 has released them
  unshipped := NEW.status = 'cancelled' AND NEW.shipped_at IS NULL AND NEW.tracking_number IS NULL AND NEW.label_purchased_at IS NULL
               AND NEW.delivered_at IS NULL AND NEW.carrier_delivered_at IS NULL;
  FOR i IN SELECT x.card_id FROM public.vault_offer_items x WHERE x.offer_id = o.id ORDER BY x.card_id LOOP
    INSERT INTO public.vault_restore_cases(order_id, vault_offer_id, card_id, owner_id, buyer_id) VALUES (NEW.id, o.id, i.card_id, o.owner_id, o.buyer_id)
    ON CONFLICT (order_id, card_id) DO NOTHING RETURNING id INTO cid;
    IF cid IS NOT NULL AND unshipped AND public.vault_restore_apply(i.card_id, o.owner_id) THEN
      UPDATE public.vault_restore_cases SET status = 'restored', basis = 'cancelled_before_shipment', decided_at = now(),
        note = 'Order cancelled before shipment' WHERE id = cid;
    END IF;
  END LOOP;
  PERFORM public.vault_offer_notify(o.owner_id, CASE WHEN unshipped THEN 'A Vault sale was cancelled before shipping. The items are back in your Vault and are not for sale, offers or trade until you turn that on.'
    ELSE 'A Vault sale was refunded. The items stay marked sold until we confirm what happened to them.' END, '/vault');
  RETURN NULL;
END $$;
CREATE TRIGGER zzz_vault_restore_open_cases AFTER UPDATE OF payment_status, status ON public.orders FOR EACH ROW EXECUTE FUNCTION public.vault_restore_open_cases();

-- Staff record what happened to the item. Only the three "the seller has it" outcomes restore it.
CREATE FUNCTION public.resolve_vault_restore(_case_id uuid, _basis text, _note text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE me uuid := auth.uid(); c public.vault_restore_cases; restore boolean;
BEGIN
  IF me IS NULL OR NOT (public.has_role(me, 'admin'::public.app_role) OR public.has_role(me, 'owner'::public.app_role)) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'staff_only');
  END IF;
  IF _basis NOT IN ('seller_retained', 'returned_verified', 'lost', 'destroyed', 'unreturned', 'buyer_retained') THEN RETURN jsonb_build_object('ok', false, 'reason', 'unknown_outcome'); END IF;
  IF length(coalesce(trim(_note), '')) < 10 THEN RETURN jsonb_build_object('ok', false, 'reason', 'note_required'); END IF;
  SELECT * INTO c FROM public.vault_restore_cases WHERE id = _case_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_found'); END IF;
  IF c.status <> 'pending' THEN RETURN jsonb_build_object('ok', false, 'reason', 'already_decided', 'status', c.status); END IF;
  IF me IN (c.owner_id, c.buyer_id) THEN RETURN jsonb_build_object('ok', false, 'reason', 'own_case'); END IF;
  restore := _basis IN ('seller_retained', 'returned_verified');
  IF restore AND NOT public.vault_restore_apply(c.card_id, c.owner_id) THEN RETURN jsonb_build_object('ok', false, 'reason', 'item_not_restorable'); END IF;
  UPDATE public.vault_restore_cases SET status = CASE WHEN restore THEN 'restored' ELSE 'not_restored' END, basis = _basis,
    decided_by = me, decided_at = now(), note = trim(_note) WHERE id = c.id;
  PERFORM public.vault_offer_notify(c.owner_id, CASE WHEN restore THEN 'An item from a refunded sale is back in your Vault. It is not for sale, offers or trade until you turn that on.'
    ELSE 'An item from a refunded sale will not return to your Vault. Open your orders for the details.' END, '/vault');
  RETURN jsonb_build_object('ok', true, 'status', CASE WHEN restore THEN 'restored' ELSE 'not_restored' END);
END $$;
REVOKE ALL ON FUNCTION public.vault_restore_block_change(), public.vault_restore_apply(uuid, uuid), public.vault_restore_open_cases() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.resolve_vault_restore(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resolve_vault_restore(uuid, text, text) TO authenticated, service_role;
