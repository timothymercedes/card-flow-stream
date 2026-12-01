-- REVIEW ONLY. Apply only AFTER the app version that sends photos is published:
-- the currently published app adds queue items without photos and would be rejected.
CREATE OR REPLACE FUNCTION public.auction_queue_require_photos() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE u text; n int;
BEGIN
  IF (auth.role() = 'service_role' AND auth.uid() IS NULL) OR current_user IN ('postgres','supabase_admin','service_role') THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND NEW.photos IS NOT DISTINCT FROM OLD.photos THEN RETURN NEW; END IF;
  IF NEW.photos IS NULL OR jsonb_typeof(NEW.photos) <> 'array' THEN RAISE EXCEPTION 'Add at least 2 real photos of the item'; END IF;
  n := jsonb_array_length(NEW.photos);
  IF n < 2 OR n > 10 THEN RAISE EXCEPTION 'Live queue items need 2 to 10 real photos'; END IF;
  FOR u IN SELECT jsonb_array_elements_text(NEW.photos) LOOP
    IF u !~* '^https://' OR u ~* '(/ai-generated/|generate-card-image|placeholder|/visualization/|images\.unsplash\.com)' THEN
      RAISE EXCEPTION 'AI or placeholder images cannot be used for items sold live'; END IF;
  END LOOP;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_auction_queue_require_photos ON public.auction_queue;
CREATE TRIGGER trg_auction_queue_require_photos BEFORE INSERT OR UPDATE OF photos ON public.auction_queue
  FOR EACH ROW EXECUTE FUNCTION public.auction_queue_require_photos();
