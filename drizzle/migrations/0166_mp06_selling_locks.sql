-- REVIEW CANDIDATE ONLY. One shared hold for every selling method (item 2).
-- Today a Buy Now order holds its unit of stock as soon as it is created, before payment (validate_order_inventory),
-- and an accepted offer closes the listing at once. The gap closed here: while every unit is held by an unpaid or
-- paid order, a new bid, a new offer or accepting an older offer is refused. The selling methods themselves are
-- kept on the listing, so they return if the hold is released.
CREATE FUNCTION public.listing_units_free(_listing_id uuid) RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT greatest(0, coalesce(l.quantity, 1) - coalesce((SELECT sum(coalesce(o.quantity, 1)) FROM public.orders o
           WHERE o.listing_id = l.id AND o.payment_status IN ('paid', 'awaiting_payment')), 0))::integer
  FROM public.listings l WHERE l.id = _listing_id $$;
REVOKE ALL ON FUNCTION public.listing_units_free(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.listing_units_free(uuid) TO authenticated, service_role;

CREATE FUNCTION public.listing_refuse_when_fully_held() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  -- The listing row is locked first, the same lock Buy Now orders and offer acceptance take, so two actions
  -- arriving together are decided one after the other.
  PERFORM 1 FROM public.listings l WHERE l.id = NEW.listing_id FOR UPDATE;
  IF TG_TABLE_NAME = 'offers' AND TG_OP = 'UPDATE' THEN
    IF NEW.status = 'accepted' AND OLD.status IS DISTINCT FROM 'accepted' AND public.listing_units_free(NEW.listing_id) < 1 THEN
      RAISE EXCEPTION 'This item is being purchased by another buyer, so the offer cannot be accepted right now.' USING ERRCODE = 'P0001';
    END IF;
  ELSIF public.listing_units_free(NEW.listing_id) < 1 THEN
    RAISE EXCEPTION 'This item is being purchased by another buyer right now.' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.listing_refuse_when_fully_held() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER trg_bids_refuse_when_held BEFORE INSERT ON public.listing_bids FOR EACH ROW EXECUTE FUNCTION public.listing_refuse_when_fully_held();
CREATE TRIGGER trg_offers_refuse_when_held BEFORE INSERT ON public.offers FOR EACH ROW EXECUTE FUNCTION public.listing_refuse_when_fully_held();
CREATE TRIGGER trg_offers_accept_refuse_when_held BEFORE UPDATE OF status ON public.offers FOR EACH ROW EXECUTE FUNCTION public.listing_refuse_when_fully_held();
