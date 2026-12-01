# Persistent Live auction shipping settings — database change for your approval

**Status: prepared and tested on a throwaway database. NOT applied to the shared database. Nothing published.**

## What works today without any database change
- When a seller opens a new show, the Live room now starts with the shipping from their most recent show instead of resetting.
- Shipping no longer switches by itself between sales once the seller has chosen it.
- The seller can set the shipping price in the Live room.
- Seller Hub shows the shipping that will carry over.

## What this change adds
- Saved settings per seller (package, method shown to buyers, price, package weight, rules), editable in Seller Hub and in the Live room.
- Every new show starts with the saved shipping, whichever screen creates the show.
- Every Live order keeps an unchangeable copy of the shipping price, method, package settings, rules and settings version used.
- Changing settings affects future sales only. Existing orders and labels are never modified.

## What changes in the shared database
| Item | Change |
|---|---|
| New table `live_shipping_settings` | One row per seller. Only that seller can read or change it. |
| `live_streams` | One trigger: a new show with no shipping set takes the seller's saved shipping. Existing shows are not changed. |
| `orders` | One new empty field `shipping_settings_snapshot`, filled only for new Live orders; one trigger that fills it; one trigger that refuses any later edit. No existing order is changed. |

## Rollback
`release-candidates/live-shipping-settings/rollback.sql` removes the triggers and functions. Saved settings and the copies on orders are kept if any exist (they are history); otherwise the table and field are removed. Tested (R1, R2).

## Things you should know
1. Single cards still follow the card shipping rules at payment (from $0.80, tracked at $20+), whatever the saved price says.
2. The seller's shipping price limit you already have still applies.
3. Not checked with a signed-in seller in the running app; I cannot sign in as a seller.

## Test results on the throwaway database
23 of 23 checks passed (`scripts/live-shipping-settings/run.sh`).

```text
PASS: 1 applying the change left the existing order and ended show untouched
PASS: 2 the seller sets shipping once (version 1)
PASS: 3 a new show starts with the saved method and price, with no setup
PASS: 4 four sales in a row (single card, bulk lot, several items, other merchandise) all use the same saved shipping; nothing resets between sales
PASS: 5 each order keeps a copy: price, method, package settings, rules and settings version
PASS: 6 ending the show does not clear the saved settings
PASS: 7 the next show starts with the same shipping again
PASS: 8 saving without changing anything keeps version 1
PASS: 9 the seller changes shipping on purpose: version 2
PASS: 10 the change did not touch any existing order
PASS: 11 only future shows and orders use the new settings
PASS: 12 the copy on an order cannot be edited, even by the server
PASS: 13 a copy supplied by the caller is ignored; the real settings are recorded
PASS: 14 Marketplace orders are not affected (no Live copy)
PASS: 15 the seller cannot edit the copy on their own order
PASS: 16 a show created with its own shipping keeps it
PASS: 17 invalid settings are refused (negative price, unknown package)
PASS: 18 another seller cannot see or change these settings, or save settings in someone else's name
PASS: 19 first seller's settings unchanged by the other seller's attempt
PASS: 20 a seller with nothing saved: the show is left as created and the order still records what the show used
PASS: 21 a signed-out visitor cannot read saved settings
PASS: R1 rollback removed the triggers and kept every order, its shipping amount and its recorded copy
PASS: R2 after rollback a new show is created exactly as today (no shipping filled in)
```

## Exact change
```sql
-- Persistent Live auction shipping settings. PREPARED, NOT APPLIED: needs owner approval.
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

```

## Exact rollback
```sql
-- Undo for persistent Live shipping settings. Orders and shows are left exactly as they are.
-- The saved settings table is dropped only when empty; the order copies are kept because they are history.
DROP TRIGGER IF EXISTS orders_shipping_snapshot_locked ON public.orders;
DROP TRIGGER IF EXISTS zz_orders_snapshot_live_shipping ON public.orders;
DROP TRIGGER IF EXISTS live_streams_apply_saved_shipping ON public.live_streams;
DROP FUNCTION IF EXISTS public.orders_shipping_snapshot_locked();
DROP FUNCTION IF EXISTS public.orders_snapshot_live_shipping();
DROP FUNCTION IF EXISTS public.live_streams_apply_saved_shipping();
DO $$
DECLARE _has boolean;
BEGIN
  IF to_regclass('public.live_shipping_settings') IS NULL THEN RETURN; END IF;
  EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.live_shipping_settings)' INTO _has;
  IF NOT _has THEN
    EXECUTE 'DROP TABLE public.live_shipping_settings';
    EXECUTE 'DROP FUNCTION public.live_shipping_settings_touch()';
  ELSE
    RAISE NOTICE 'saved settings exist and were kept (still private to each seller)';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.orders WHERE shipping_settings_snapshot IS NOT NULL) THEN
    ALTER TABLE public.orders DROP COLUMN IF EXISTS shipping_settings_snapshot;
  ELSE
    RAISE NOTICE 'order shipping copies exist and were kept';
  END IF;
END $$;

```
