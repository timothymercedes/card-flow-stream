-- Persistent Live auction shipping settings. Applied to the shared database as 0114 (owner-approved Dec 1, 2026).
-- A Live seller sets shipping once; it is reused for every later show until the seller changes it.
-- Every Live order keeps an unchangeable copy of the settings that applied when it was created.
-- Additive only: 1 table, 1 nullable column on orders, 4 triggers, functions. No existing row is changed.

-- 1. One saved settings row per seller. Only that seller can read or change it.
CREATE TABLE public.live_shipping_settings (
  seller_id   uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  preset      text NOT NULL CHECK (preset IN ('stamp','pwe','bubble','small_box')),
  method      text NOT NULL CHECK (length(trim(method)) BETWEEN 1 AND 80),
  price_cents integer NOT NULL CHECK (price_cents BETWEEN 0 AND 50000),
  weight_oz   numeric NOT NULL CHECK (weight_oz > 0 AND weight_oz <= 1120),
  rules       jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(rules) = 'object'),
  version     integer NOT NULL DEFAULT 1,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON public.live_shipping_settings TO authenticated;
GRANT ALL ON public.live_shipping_settings TO service_role;
ALTER TABLE public.live_shipping_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Seller reads own live shipping settings" ON public.live_shipping_settings FOR SELECT TO authenticated USING (auth.uid() = seller_id);
CREATE POLICY "Seller saves own live shipping settings" ON public.live_shipping_settings FOR INSERT TO authenticated WITH CHECK (auth.uid() = seller_id);
CREATE POLICY "Seller updates own live shipping settings" ON public.live_shipping_settings FOR UPDATE TO authenticated USING (auth.uid() = seller_id) WITH CHECK (auth.uid() = seller_id);

-- 2. Each real change gets the next version number, so an order can say exactly which settings it used.
CREATE FUNCTION public.live_shipping_settings_touch() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  NEW.seller_id := OLD.seller_id; NEW.created_at := OLD.created_at;
  IF (NEW.preset, NEW.method, NEW.price_cents, NEW.weight_oz, NEW.rules) IS DISTINCT FROM (OLD.preset, OLD.method, OLD.price_cents, OLD.weight_oz, OLD.rules) THEN
    NEW.version := OLD.version + 1; NEW.updated_at := now();
  ELSE
    NEW.version := OLD.version; NEW.updated_at := OLD.updated_at;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER live_shipping_settings_touch BEFORE UPDATE ON public.live_shipping_settings
  FOR EACH ROW EXECUTE FUNCTION public.live_shipping_settings_touch();

-- 3. A new show starts with the seller's saved shipping. A show created with its own shipping is left alone.
CREATE FUNCTION public.live_streams_apply_saved_shipping() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.live_shipping_settings%ROWTYPE;
BEGIN
  IF NEW.shipping_method IS NOT NULL THEN RETURN NEW; END IF;
  SELECT * INTO s FROM public.live_shipping_settings WHERE seller_id = NEW.seller_id;
  IF FOUND THEN NEW.shipping_method := s.method; NEW.shipping_price := s.price_cents / 100.0; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.live_streams_apply_saved_shipping() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER live_streams_apply_saved_shipping BEFORE INSERT ON public.live_streams
  FOR EACH ROW EXECUTE FUNCTION public.live_streams_apply_saved_shipping();

-- 4. Each Live order keeps a copy of the shipping settings in force when it was created.
ALTER TABLE public.orders ADD COLUMN shipping_settings_snapshot jsonb;
COMMENT ON COLUMN public.orders.shipping_settings_snapshot IS 'Live orders: the seller''s shipping price, method, package settings and rules when the order was created. Never changed afterwards.';
CREATE FUNCTION public.orders_snapshot_live_shipping() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE st record; s public.live_shipping_settings%ROWTYPE;
BEGIN
  NEW.shipping_settings_snapshot := NULL;   -- never accepted from the caller
  IF NEW.stream_id IS NULL THEN RETURN NEW; END IF;
  SELECT shipping_price, shipping_method, shipping_service_tier INTO st FROM public.live_streams WHERE id = NEW.stream_id;
  IF NOT FOUND THEN RETURN NEW; END IF;
  SELECT * INTO s FROM public.live_shipping_settings WHERE seller_id = NEW.seller_id;
  NEW.shipping_settings_snapshot := jsonb_build_object(
    'captured_at', now(), 'stream_id', NEW.stream_id,
    'shipping_price_cents', round(COALESCE(st.shipping_price, 0) * 100)::int,
    'shipping_method', st.shipping_method, 'service_tier', st.shipping_service_tier,
    'saved_settings', CASE WHEN s.seller_id IS NULL THEN NULL ELSE jsonb_build_object(
      'version', s.version, 'preset', s.preset, 'method', s.method, 'price_cents', s.price_cents,
      'weight_oz', s.weight_oz, 'rules', s.rules, 'updated_at', s.updated_at) END);
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.orders_snapshot_live_shipping() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER zz_orders_snapshot_live_shipping BEFORE INSERT ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.orders_snapshot_live_shipping();

-- 5. The copy on an order can never be edited, by anyone.
CREATE FUNCTION public.orders_shipping_snapshot_locked() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.shipping_settings_snapshot IS DISTINCT FROM OLD.shipping_settings_snapshot THEN
    RAISE EXCEPTION 'The shipping settings recorded on an order cannot be changed';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER orders_shipping_snapshot_locked BEFORE UPDATE OF shipping_settings_snapshot ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.orders_shipping_snapshot_locked();
-- 0115 (approved Dec 1, 2026): the shared database grants new tables to visitors by default, so access was reset to the tested set.
REVOKE ALL ON public.live_shipping_settings FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.live_shipping_settings TO authenticated;
GRANT ALL ON public.live_shipping_settings TO service_role;
