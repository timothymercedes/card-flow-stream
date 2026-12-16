-- Saved Center alerts (review candidate, NOT applied to the live database).
-- 1. Repairs two live notice steps that use a notice kind the notice rules refuse:
--    - the wishlist match step, which today makes the SELLER'S NEW LISTING FAIL whenever a member with
--      notices switched on has a matching wishlist entry;
--    - the saved-search step, whose alerts are silently dropped.
-- 2. Adds price-drop and back-in-stock alerts for hearted Marketplace items, optional per item.
-- One new column, one new table, two new functions, one new trigger; replaces the two repaired functions.

ALTER TABLE public.listing_favorites ADD COLUMN IF NOT EXISTS alerts_enabled boolean NOT NULL DEFAULT true;
COMMENT ON COLUMN public.listing_favorites.alerts_enabled IS 'The member wants price-drop and back-in-stock alerts for this saved item.';

-- When each alert was last sent, so a seller moving a price up and down cannot flood anyone. Server-only.
CREATE TABLE IF NOT EXISTS public.saved_listing_alerts (
  user_id uuid NOT NULL, listing_id uuid NOT NULL,
  kind text NOT NULL,
  last_price numeric, sent_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, listing_id, kind)
);
ALTER TABLE public.saved_listing_alerts DROP CONSTRAINT IF EXISTS saved_listing_alerts_kind_check;
ALTER TABLE public.saved_listing_alerts ADD CONSTRAINT saved_listing_alerts_kind_check CHECK (kind IN ('price_drop', 'restock', 'trade_open', 'auction_ending'));
CREATE INDEX IF NOT EXISTS saved_listing_alerts_listing ON public.saved_listing_alerts (listing_id);
REVOKE ALL ON public.saved_listing_alerts FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.saved_listing_alerts TO service_role;
ALTER TABLE public.saved_listing_alerts ENABLE ROW LEVEL SECURITY;

-- A member switches alerts on or off for one of their own saved items. True when the item is saved.
CREATE OR REPLACE FUNCTION public.set_listing_alerts(_listing uuid, _on boolean) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE _me uuid := auth.uid(); _n integer;
BEGIN
  IF _me IS NULL THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501'; END IF;
  UPDATE public.listing_favorites SET alerts_enabled = COALESCE(_on, true) WHERE user_id = _me AND listing_id = _listing;
  GET DIAGNOSTICS _n = ROW_COUNT;
  RETURN _n > 0;
END $$;
REVOKE ALL ON FUNCTION public.set_listing_alerts(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_listing_alerts(uuid, boolean) TO authenticated, service_role;

-- Price drop (fixed price or Buy Now; never a bid) and back in stock, for members who saved the item.
-- At most one alert of each kind per member and item every 6 hours. Nothing here can stop the seller's change:
-- every failure is swallowed, one member at a time, so one refused notice never costs the others theirs.
CREATE OR REPLACE FUNCTION public.notify_saved_listing_changes() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE f record; _old numeric; _new numeric; _dropped boolean; _restocked boolean; _trade boolean; _hit boolean; _kind text;
BEGIN
  BEGIN
    IF COALESCE(NEW.is_demo, false) OR NEW.visibility <> 'public' OR NEW.closed_at IS NOT NULL
       OR NEW.auction_status IN ('draft', 'private', 'cancelled') OR NEW.expires_at <= now() THEN RETURN NULL; END IF;
    _old := CASE WHEN OLD.is_auction THEN OLD.buy_now_price ELSE COALESCE(OLD.price, OLD.buy_now_price) END;
    _new := CASE WHEN NEW.is_auction THEN NEW.buy_now_price ELSE COALESCE(NEW.price, NEW.buy_now_price) END;
    _dropped := _old IS NOT NULL AND _new IS NOT NULL AND _new > 0 AND _new < _old;
    _restocked := COALESCE(OLD.sold_count, 0) >= GREATEST(1, COALESCE(OLD.quantity, 1))
              AND COALESCE(NEW.sold_count, 0) < GREATEST(1, COALESCE(NEW.quantity, 1));
    -- the seller newly accepts trades for it (PB Trade); the column is read by name so an older table is tolerated
    _trade := COALESCE((to_jsonb(NEW)->>'accepts_trades')::boolean, false) AND NOT COALESCE((to_jsonb(OLD)->>'accepts_trades')::boolean, false);
    IF NOT _dropped AND NOT _restocked AND NOT _trade THEN RETURN NULL; END IF;
    _kind := CASE WHEN _restocked THEN 'restock' WHEN _dropped THEN 'price_drop' ELSE 'trade_open' END;
    FOR f IN SELECT lf.user_id FROM public.listing_favorites lf
              WHERE lf.listing_id = NEW.id AND lf.alerts_enabled AND lf.user_id <> NEW.seller_id
              ORDER BY lf.created_at LIMIT 500 LOOP
      BEGIN
        INSERT INTO public.saved_listing_alerts (user_id, listing_id, kind, last_price, sent_at)
        VALUES (f.user_id, NEW.id, _kind, _new, now())
        ON CONFLICT (user_id, listing_id, kind) DO UPDATE SET sent_at = now(), last_price = EXCLUDED.last_price
          WHERE saved_listing_alerts.sent_at < now() - interval '6 hours';
        GET DIAGNOSTICS _hit = ROW_COUNT;
        IF _hit THEN
          PERFORM public.notify_user(_user_id => f.user_id, _type => 'listing', _category => 'system',
            _body => CASE WHEN _restocked THEN 'Back in stock: ' || left(NEW.title, 80)
                          WHEN _kind = 'trade_open' THEN 'Now open for trades: ' || left(NEW.title, 80)
                          ELSE 'Price drop: ' || left(NEW.title, 80) || ' is now $' || to_char(_new, 'FM999999990.00') || ' (was $' || to_char(_old, 'FM999999990.00') || ')' END,
            _link => '/market/' || NEW.id);
        END IF;
      EXCEPTION WHEN OTHERS THEN NULL;
      END;
    END LOOP;
  EXCEPTION WHEN OTHERS THEN NULL;
  END;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.notify_saved_listing_changes() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS listings_saved_item_alerts ON public.listings;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'listings' AND column_name = 'accepts_trades') THEN
    CREATE TRIGGER listings_saved_item_alerts AFTER UPDATE OF price, buy_now_price, quantity, sold_count, accepts_trades ON public.listings
      FOR EACH ROW EXECUTE FUNCTION public.notify_saved_listing_changes();
  ELSE
    CREATE TRIGGER listings_saved_item_alerts AFTER UPDATE OF price, buy_now_price, quantity, sold_count ON public.listings
      FOR EACH ROW EXECUTE FUNCTION public.notify_saved_listing_changes();
  END IF;
END $$;

-- Auction ending soon, for members who saved the auction. Scheduled, server only. One alert per member and auction
-- (again only after six hours, which covers a relisted auction); the seller is never alerted, switched-off items
-- are skipped, and one refused notice never costs the other members theirs.
CREATE OR REPLACE FUNCTION public.saved_auction_ending_alerts_due(_within_minutes integer DEFAULT 60) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE f record; _sent integer := 0; _hit integer;
BEGIN
  FOR f IN SELECT lf.user_id, l.id, l.title, l.auction_ends_at FROM public.listings l JOIN public.listing_favorites lf ON lf.listing_id = l.id
            WHERE l.is_auction AND l.auction_status = 'active' AND l.visibility = 'public' AND l.closed_at IS NULL AND NOT COALESCE(l.is_demo, false)
              AND l.auction_ends_at > now() AND l.auction_ends_at <= now() + make_interval(mins => LEAST(GREATEST(COALESCE(_within_minutes, 60), 5), 1440))
              AND lf.alerts_enabled AND lf.user_id <> l.seller_id
            ORDER BY l.auction_ends_at, lf.created_at LIMIT 2000 LOOP
    BEGIN
      INSERT INTO public.saved_listing_alerts (user_id, listing_id, kind, sent_at) VALUES (f.user_id, f.id, 'auction_ending', now())
      ON CONFLICT (user_id, listing_id, kind) DO UPDATE SET sent_at = now() WHERE saved_listing_alerts.sent_at < now() - interval '6 hours';
      GET DIAGNOSTICS _hit = ROW_COUNT;
      IF _hit > 0 THEN
        PERFORM public.notify_user(_user_id => f.user_id, _type => 'listing', _category => 'system',
          _body => 'Ending soon: the auction for ' || left(f.title, 80) || ' that you saved ends in '
                   || GREATEST(1, ceil(extract(epoch FROM f.auction_ends_at - now()) / 60))::int || ' minutes', _link => '/market/' || f.id);
        _sent := _sent + 1;
      END IF;
    EXCEPTION WHEN OTHERS THEN NULL;
    END;
  END LOOP;
  RETURN _sent;
END $$;
REVOKE ALL ON FUNCTION public.saved_auction_ending_alerts_due(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.saved_auction_ending_alerts_due(integer) TO service_role;

-- Repair 1: wishlist matches. Same matching as live; the notice kind is one the notice rules accept, and a
-- refused notice can no longer stop the listing from being created.
CREATE OR REPLACE FUNCTION public.match_wishlist_on_listing()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE w RECORD; lprice numeric;
BEGIN
  IF NEW.is_demo THEN RETURN NEW; END IF;
  lprice := COALESCE(NEW.buy_now_price, NEW.price, NEW.current_bid, NEW.starting_bid);
  FOR w IN
    SELECT wi.* FROM public.wishlist_items wi
    WHERE wi.notify_sale = true
      AND wi.user_id <> NEW.seller_id
      AND (
        (wi.tcg_number IS NOT NULL AND NEW.tcg_number IS NOT NULL
          AND lower(trim(wi.tcg_number)) = lower(trim(NEW.tcg_number))
          AND (wi.set_name IS NULL OR NEW.tcg_set IS NULL
               OR lower(trim(wi.set_name)) = lower(trim(NEW.tcg_set))))
        OR (wi.tcg_number IS NULL AND length(trim(wi.name)) > 2
            AND NEW.title ILIKE '%' || wi.name || '%')
      )
      AND (wi.max_price IS NULL OR lprice IS NULL OR lprice <= wi.max_price)
  LOOP
    BEGIN
      PERFORM public.notify_user(
        _user_id => w.user_id,
        _category => 'system',
        _body => left('A card on your wishlist "' || w.name || '" was just listed'
                 || COALESCE(' for $' || lprice::text, '') || '.', 500),
        _type => 'listing',
        _link => '/market/' || NEW.id);
    EXCEPTION WHEN OTHERS THEN NULL;
    END;
  END LOOP;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN RETURN NEW;
END; $function$;

-- Repair 2: saved-search alerts. Same matching as live; only the notice kind changes so the alert is delivered.
CREATE OR REPLACE FUNCTION public.notify_saved_search_matches()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE s record;
BEGIN
  FOR s IN SELECT * FROM public.saved_searches
    WHERE alerts_enabled AND user_id <> NEW.seller_id
      AND (query = '' OR NEW.title ILIKE '%' || query || '%')
      AND (max_price IS NULL OR COALESCE(NEW.price, NEW.starting_bid, 0) <= max_price)
      AND (last_alerted_at IS NULL OR last_alerted_at < now() - interval '10 minutes')
    LIMIT 200
  LOOP
    BEGIN
      PERFORM public.notify_user(_user_id => s.user_id, _type => 'listing', _category => 'marketplace',
        _body => 'New match for "' || left(COALESCE(NULLIF(s.query,''),'your search'), 100) || '": ' || left(NEW.title, 80),
        _link => '/market/' || NEW.id);
      UPDATE public.saved_searches SET last_alerted_at = now() WHERE id = s.id;
    EXCEPTION WHEN OTHERS THEN NULL;
    END;
  END LOOP;
  RETURN NEW;
EXCEPTION WHEN others THEN RETURN NEW;
END $function$;
