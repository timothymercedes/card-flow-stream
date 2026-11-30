ALTER TABLE public.listing_moderation_checks ADD COLUMN IF NOT EXISTS image_sha256 text;
CREATE INDEX IF NOT EXISTS listing_moderation_checks_image_sha256_idx ON public.listing_moderation_checks (image_sha256) WHERE image_sha256 IS NOT NULL;

CREATE OR REPLACE FUNCTION public.orders_check_tracking_number()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  _tn text;
  _other record;
BEGIN
  IF NEW.tracking_number IS NULL OR NEW.tracking_number IS NOT DISTINCT FROM OLD.tracking_number THEN
    RETURN NEW;
  END IF;
  _tn := upper(regexp_replace(NEW.tracking_number, '[\s-]', '', 'g'));
  IF auth.uid() IS NOT NULL THEN
    IF length(_tn) < 8 OR length(_tn) > 40 OR _tn !~ '^[A-Z0-9]+$'
       OR _tn ~ '^(.)\1+$'
       OR position(_tn in '01234567890123456789012345678901234567890') > 0
       OR position(_tn in '98765432109876543210987654321098765432109') > 0
       OR _tn ~ '(TEST|FAKE|NONE|NULL|XXXX)' THEN
      RAISE EXCEPTION 'invalid_tracking_number' USING HINT = 'Enter the real tracking number from your shipping label.';
    END IF;
  END IF;
  SELECT o.id, o.seller_id INTO _other FROM public.orders o
   WHERE o.id <> NEW.id AND o.tracking_number IS NOT NULL
     AND upper(regexp_replace(o.tracking_number, '[\s-]', '', 'g')) = _tn
   LIMIT 1;
  IF FOUND THEN
    INSERT INTO public.fraud_flags (user_id, flag_type, severity, auto_action, details)
    VALUES (NEW.seller_id, 'tracking_reuse',
            CASE WHEN _other.seller_id IS DISTINCT FROM NEW.seller_id THEN 'high' ELSE 'medium' END,
            'review', jsonb_build_object('order_id', NEW.id, 'other_order_id', _other.id, 'cross_seller', _other.seller_id IS DISTINCT FROM NEW.seller_id));
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.orders_check_tracking_number() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_orders_check_tracking ON public.orders;
CREATE TRIGGER trg_orders_check_tracking BEFORE UPDATE OF tracking_number ON public.orders
FOR EACH ROW EXECUTE FUNCTION public.orders_check_tracking_number();