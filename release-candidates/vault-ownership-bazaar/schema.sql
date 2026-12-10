-- PB Bazaar Vault ownership after verified payment. Adds three functions and one trigger; no existing
-- function, policy, grant, payment, inventory or order rule is replaced. The trigger swallows acquisition
-- faults so a Vault problem can never refuse or roll back a paid Bazaar order.

-- Internal, idempotent acquisition step. One Vault item is created for every unit on every order line.
-- vault_acquisitions.order_id is the shared order identifier already used by the existing ownership guard;
-- a repeated payment notice or retry finds the earlier order and creates nothing again.
CREATE FUNCTION public._bazaar_vault_acquire(_order_id uuid) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  o public.bazaar_orders%ROWTYPE;
  seller uuid;
  i record;
  n integer;
  u integer := 0;
  cid uuid;
  made integer := 0;
BEGIN
  SELECT * INTO o FROM public.bazaar_orders WHERE id = _order_id FOR UPDATE;
  IF NOT FOUND OR o.paid_at IS NULL OR o.status IN ('pending_payment', 'payment_failed', 'expired', 'canceled') THEN
    RETURN 0;
  END IF;
  IF EXISTS (SELECT 1 FROM public.vault_acquisitions a WHERE a.order_id = _order_id) THEN RETURN 0; END IF;
  SELECT st.owner_id INTO seller FROM public.bazaar_stores st WHERE st.id = o.store_id;

  FOR i IN
    SELECT bi.title, bi.variant_label, bi.image_url, bi.quantity, bi.unit_price_cents, pr.department
    FROM public.bazaar_order_items bi
    LEFT JOIN public.bazaar_products pr ON pr.id = bi.product_id
    WHERE bi.order_id = _order_id
    ORDER BY bi.id
  LOOP
    FOR n IN 1..i.quantity LOOP
      u := u + 1;
      INSERT INTO public.vault_cards(
        user_id, name, image_url, category, visibility, purchase_price, purchase_date, purchased_from,
        accept_offers, accept_trades, collection_only
      ) VALUES (
        o.buyer_id,
        left(i.title || coalesce(' — ' || nullif(btrim(i.variant_label), ''), ''), 240),
        i.image_url, i.department, CASE WHEN o.status = 'delivered' THEN 'public' ELSE 'private' END,
        i.unit_price_cents / 100.0, o.paid_at::date,
        'PB Bazaar order ' || o.order_number, false, false, false
      ) RETURNING id INTO cid;
      INSERT INTO public.vault_acquisitions(order_id, unit, buyer_id, seller_id, card_id, source_card_id, state, settled_at)
      VALUES (o.id, u, o.buyer_id, seller, cid, NULL,
              CASE WHEN o.status = 'delivered' THEN 'owned' ELSE 'awaiting_delivery' END,
              CASE WHEN o.status = 'delivered' THEN o.paid_at END);
      made := made + 1;
    END LOOP;
  END LOOP;
  RETURN made;
END $$;
REVOKE ALL ON FUNCTION public._bazaar_vault_acquire(uuid) FROM PUBLIC, anon, authenticated, service_role;

-- Explicit recovery for a payment whose Vault step previously failed. Only the server credential may call it;
-- ordinary members, visitors, store staff and administrators cannot create or repair ownership themselves.
CREATE FUNCTION public.bazaar_vault_ownership_repair(_order_id uuid) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE o public.bazaar_orders%ROWTYPE; made integer;
BEGIN
  -- EXECUTE is granted to service_role alone; the definer's current_user is its owner for every caller.
  made := public._bazaar_vault_acquire(_order_id);
  SELECT * INTO o FROM public.bazaar_orders WHERE id = _order_id;
  IF o.status = 'delivered' THEN
    WITH done AS (
      UPDATE public.vault_acquisitions SET state = 'owned', settled_at = coalesce(settled_at, now())
      WHERE order_id = _order_id AND state = 'awaiting_delivery' RETURNING card_id
    )
    UPDATE public.vault_cards v SET visibility = 'public' FROM done WHERE v.id = done.card_id;
  END IF;
  RETURN made;
END $$;
REVOKE ALL ON FUNCTION public.bazaar_vault_ownership_repair(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.bazaar_vault_ownership_repair(uuid) TO service_role;

CREATE FUNCTION public.bazaar_order_vault_ownership() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  BEGIN
    -- The signed settlement step stamps paid_at. Authorization-only, pending and failed payments do not qualify.
    IF NEW.paid_at IS NOT NULL AND (TG_OP = 'INSERT' OR OLD.paid_at IS DISTINCT FROM NEW.paid_at) THEN
      PERFORM public._bazaar_vault_acquire(NEW.id);
    END IF;

    IF TG_OP = 'UPDATE' THEN
      IF NEW.status = 'delivered' AND OLD.status IS DISTINCT FROM 'delivered' THEN
        -- Actual recorded delivery ends the incoming restriction. No payout timeout is treated as receipt.
        WITH done AS (
          UPDATE public.vault_acquisitions SET state = 'owned', settled_at = now()
          WHERE order_id = NEW.id AND state = 'awaiting_delivery' RETURNING card_id
        )
        UPDATE public.vault_cards v SET visibility = 'public' FROM done WHERE v.id = done.card_id;
      ELSIF NEW.status = 'canceled' AND OLD.status IS DISTINCT FROM 'canceled' AND OLD.status <> 'delivered' THEN
        -- Cancellation before recorded delivery withdraws the incoming item. After delivery, cancellation or a
        -- refund alone never decides possession; the owned item and its history remain for reconciliation.
        WITH undone AS (
          UPDATE public.vault_acquisitions SET state = 'reversed', settled_at = now()
          WHERE order_id = NEW.id AND state = 'awaiting_delivery' RETURNING card_id
        )
        UPDATE public.vault_cards v
        SET status = 'reversed', visibility = 'private', accept_offers = false, accept_trades = false, collection_only = true
        FROM undone WHERE v.id = undone.card_id;
      END IF;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'bazaar_order_vault_ownership skipped for order %: %', NEW.id, SQLERRM;
  END;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.bazaar_order_vault_ownership() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER zzzz_bazaar_order_vault_ownership
AFTER INSERT OR UPDATE ON public.bazaar_orders
FOR EACH ROW EXECUTE FUNCTION public.bazaar_order_vault_ownership();
