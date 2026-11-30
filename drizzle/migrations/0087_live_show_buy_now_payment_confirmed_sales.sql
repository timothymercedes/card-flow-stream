ALTER TABLE public.auction_queue
  ADD COLUMN IF NOT EXISTS reserved_by uuid,
  ADD COLUMN IF NOT EXISTS reserved_order_id uuid,
  ADD COLUMN IF NOT EXISTS reserved_until timestamptz;
CREATE INDEX IF NOT EXISTS auction_queue_reserved_order_idx ON public.auction_queue(reserved_order_id) WHERE reserved_order_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.security_queue_sale_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $fn$
DECLARE owner_name name; trusted boolean; changed boolean;
BEGIN
  SELECT pg_get_userbyid(relowner) INTO owner_name FROM pg_class WHERE oid = TG_RELID;
  trusted := current_user = owner_name OR current_user IN ('service_role','postgres','supabase_admin');
  IF TG_OP = 'INSERT' THEN
    changed := NEW.sold_to IS NOT NULL OR NEW.sold_at IS NOT NULL OR NEW.order_id IS NOT NULL OR NEW.status = 'sold'
      OR NEW.reserved_by IS NOT NULL OR NEW.reserved_order_id IS NOT NULL OR NEW.reserved_until IS NOT NULL;
  ELSE
    changed := ROW(NEW.sold_to,NEW.sold_at,NEW.order_id,NEW.reserved_by,NEW.reserved_order_id,NEW.reserved_until)
      IS DISTINCT FROM ROW(OLD.sold_to,OLD.sold_at,OLD.order_id,OLD.reserved_by,OLD.reserved_order_id,OLD.reserved_until)
      OR (NEW.status = 'sold' AND OLD.status IS DISTINCT FROM 'sold')
      OR (OLD.sold_to IS NOT NULL AND ROW(NEW.host_id,NEW.stream_id,NEW.vault_card_id,NEW.status)
        IS DISTINCT FROM ROW(OLD.host_id,OLD.stream_id,OLD.vault_card_id,OLD.status));
  END IF;
  IF changed AND NOT trusted THEN RAISE EXCEPTION 'Only verified settlement may change sale state' USING ERRCODE='42501'; END IF;
  IF NEW.sold_to IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.sold_to IS DISTINCT FROM OLD.sold_to OR NEW.order_id IS DISTINCT FROM OLD.order_id) THEN
    IF NEW.order_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.orders o WHERE o.id = NEW.order_id AND o.payment_status = 'paid'
        AND o.buyer_id = NEW.sold_to AND o.seller_id = NEW.host_id AND o.stream_id IS NOT DISTINCT FROM NEW.stream_id
    ) THEN RAISE EXCEPTION 'Sale requires a matching paid order' USING ERRCODE='42501'; END IF;
    IF NEW.vault_card_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.vault_cards v WHERE v.id = NEW.vault_card_id AND v.user_id = NEW.host_id
    ) THEN RAISE EXCEPTION 'Vault card does not belong to the seller' USING ERRCODE='42501'; END IF;
  ELSIF NEW.status = 'sold' AND NEW.sold_to IS NULL THEN
    RAISE EXCEPTION 'Sale requires a matching paid order' USING ERRCODE='42501';
  END IF;
  RETURN NEW;
END
$fn$;
REVOKE ALL ON FUNCTION public.security_queue_sale_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS a_security_queue_sale_guard ON public.auction_queue;
CREATE TRIGGER a_security_queue_sale_guard BEFORE INSERT OR UPDATE ON public.auction_queue
  FOR EACH ROW EXECUTE FUNCTION public.security_queue_sale_guard();

CREATE OR REPLACE FUNCTION public.mark_vault_card_sold_on_queue_sold()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
BEGIN
  IF NEW.vault_card_id IS NOT NULL AND NEW.sold_to IS NOT NULL AND OLD.sold_to IS DISTINCT FROM NEW.sold_to THEN
    IF NOT EXISTS (SELECT 1 FROM public.orders o WHERE o.id = NEW.order_id AND o.payment_status = 'paid'
      AND o.buyer_id = NEW.sold_to AND o.seller_id = NEW.host_id) THEN
      RAISE EXCEPTION 'Vault sale requires verified payment' USING ERRCODE='42501';
    END IF;
    UPDATE public.vault_cards SET status = 'sold', updated_at = now()
      WHERE id = NEW.vault_card_id AND user_id = NEW.host_id AND status <> 'sold';
  END IF;
  RETURN NEW;
END
$fn$;
REVOKE ALL ON FUNCTION public.mark_vault_card_sold_on_queue_sold() FROM PUBLIC, anon, authenticated;

-- Atomic Buy Now hold: one row lock, one order, idempotent per buyer.
CREATE OR REPLACE FUNCTION public.queue_buy_now_reserve(_item uuid, _buyer uuid, _ship_name text DEFAULT '', _hold_minutes int DEFAULT 30)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE q public.auction_queue%ROWTYPE; price numeric; new_order uuid;
BEGIN
  SELECT * INTO q FROM public.auction_queue WHERE id = _item FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Item not found'; END IF;
  IF q.sold_to IS NOT NULL OR q.status = 'sold' THEN RAISE EXCEPTION 'Item already sold'; END IF;
  IF q.host_id = _buyer THEN RAISE EXCEPTION 'You can''t buy your own item'; END IF;
  price := coalesce(q.buy_now_price, q.snipe_price, 0);
  IF price <= 0 THEN RAISE EXCEPTION 'This item has no Buy Now price'; END IF;
  IF q.reserved_order_id IS NOT NULL AND q.reserved_until > now() THEN
    IF q.reserved_by = _buyer THEN RETURN q.reserved_order_id; END IF;
    RAISE EXCEPTION 'Another buyer is paying for this item right now';
  END IF;
  IF q.reserved_order_id IS NOT NULL THEN
    UPDATE public.orders SET payment_status = 'cancelled', status = 'cancelled'
      WHERE id = q.reserved_order_id AND payment_status = 'awaiting_payment';
  END IF;
  INSERT INTO public.orders(buyer_id, seller_id, title, amount, quantity, item_image_url, stream_id,
    payment_status, status, ship_address, ship_city, ship_zip, ship_name, ship_country)
  VALUES (_buyer, q.host_id, q.title, price, 1, q.image_url, q.stream_id,
    'awaiting_payment', 'pending', '', '', '', coalesce(_ship_name,''), 'US')
  RETURNING id INTO new_order;
  UPDATE public.auction_queue SET reserved_by = _buyer, reserved_order_id = new_order,
    reserved_until = now() + make_interval(mins => greatest(5, least(_hold_minutes, 120)))
    WHERE id = _item;
  RETURN new_order;
END
$fn$;
REVOKE ALL ON FUNCTION public.queue_buy_now_reserve(uuid,uuid,text,int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.queue_buy_now_reserve(uuid,uuid,text,int) TO service_role;

-- Payment state drives sale state: paid -> sold; failed/cancelled/refunded -> hold released.
CREATE OR REPLACE FUNCTION public.queue_buy_now_settle_on_payment()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE n int;
BEGIN
  IF NEW.payment_status IS NOT DISTINCT FROM OLD.payment_status THEN RETURN NEW; END IF;
  IF NEW.payment_status = 'paid' THEN
    UPDATE public.auction_queue SET sold_to = NEW.buyer_id, sold_at = now(), order_id = NEW.id, status = 'sold',
      reserved_by = NULL, reserved_order_id = NULL, reserved_until = NULL
      WHERE reserved_order_id = NEW.id AND sold_to IS NULL AND reserved_by = NEW.buyer_id;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n = 0 AND OLD.payment_status = 'cancelled' AND NEW.stream_id IS NOT NULL THEN
      INSERT INTO public.financial_integrity_alerts(severity, kind, order_id, amount_cents, details)
      VALUES ('critical', 'buy_now_paid_after_hold_lost', NEW.id, round(NEW.amount * 100)::bigint,
        jsonb_build_object('note', 'Order paid after its Buy Now hold was released; refund or fulfil manually'));
    END IF;
  ELSIF NEW.payment_status IN ('failed','cancelled','refunded','payment_failed') THEN
    UPDATE public.auction_queue SET reserved_by = NULL, reserved_order_id = NULL, reserved_until = NULL
      WHERE reserved_order_id = NEW.id AND sold_to IS NULL;
  END IF;
  RETURN NEW;
END
$fn$;
REVOKE ALL ON FUNCTION public.queue_buy_now_settle_on_payment() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS queue_buy_now_settle_on_payment ON public.orders;
CREATE TRIGGER queue_buy_now_settle_on_payment AFTER UPDATE OF payment_status ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.queue_buy_now_settle_on_payment();