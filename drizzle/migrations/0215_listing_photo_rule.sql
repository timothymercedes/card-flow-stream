-- Marketplace photo rule enforced where it cannot be skipped (Dec 12 2026). The listing screens already require photos; a
-- member writing to the data service directly could publish a listing with none. Browser writes only: staff tools and
-- settlement steps running as the server are unaffected. Existing listings are not touched unless their photos are changed.
CREATE FUNCTION public.listing_photo_rule() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE n integer; need integer;
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') THEN RETURN NEW; END IF;
  IF NEW.channel IS DISTINCT FROM 'marketplace' THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND NEW.image_url IS NOT DISTINCT FROM OLD.image_url AND NEW.back_image_url IS NOT DISTINCT FROM OLD.back_image_url
     AND NEW.product_details IS NOT DISTINCT FROM OLD.product_details THEN RETURN NEW; END IF;
  SELECT count(*) INTO n FROM (
    SELECT DISTINCT u FROM (
      SELECT NEW.image_url AS u UNION ALL SELECT NEW.back_image_url
      UNION ALL SELECT x FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(NEW.product_details -> 'photos') = 'array' THEN NEW.product_details -> 'photos' ELSE '[]'::jsonb END) AS x
    ) a WHERE u ~* '^https?://'
  ) d;
  need := CASE WHEN NEW.listing_type = 'trade' THEN 1 ELSE 2 END;   -- a trade-only listing shows the Vault item's own picture
  IF n < need THEN
    RAISE EXCEPTION 'Add at least % real photo(s) of the item before listing it.', need USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER a_listing_photo_rule BEFORE INSERT OR UPDATE ON public.listings FOR EACH ROW EXECUTE FUNCTION public.listing_photo_rule();