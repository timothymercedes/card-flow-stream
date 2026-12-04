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
