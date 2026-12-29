DO $$
DECLARE
  _me uuid := '10000000-0000-0000-0000-000000000001';
  _cnt int;
  _flag boolean;
BEGIN
  -- 1. Active listing appears with sold = false
  SELECT (items->0->>'sold')::boolean INTO _flag FROM public.following_stores_cards(_me) WHERE kind='new_arrivals' AND title='Luffy Active';
  IF _flag IS DISTINCT FROM false THEN RAISE EXCEPTION 'expected active listing sold=false, got %', _flag; END IF;

  -- 2. Sold buy_now listing (Jinbe) appears with sold = true
  SELECT (items->0->>'sold')::boolean INTO _flag FROM public.following_stores_cards(_me) WHERE kind='new_arrivals' AND title='Jinbe Sold BuyNow';
  IF _flag IS DISTINCT FROM true THEN RAISE EXCEPTION 'expected Jinbe sold=true, got %', _flag; END IF;

  -- 3. Sold offer listing (sold_count = quantity) appears with sold = true
  SELECT (items->0->>'sold')::boolean INTO _flag FROM public.following_stores_cards(_me) WHERE kind='new_arrivals' AND title='Dragonite Sold Offer';
  IF _flag IS DISTINCT FROM true THEN RAISE EXCEPTION 'expected Dragonite sold=true, got %', _flag; END IF;

  -- 4. Reserved unpaid offer listing stays hidden
  SELECT count(*) INTO _cnt FROM public.following_stores_cards(_me) WHERE title='Dark Dugtrio Reserved';
  IF _cnt <> 0 THEN RAISE EXCEPTION 'expected reserved unpaid offer hidden, got %', _cnt; END IF;

  -- 5. Private, demo, cancelled, expired-unsold stay hidden
  SELECT count(*) INTO _cnt FROM public.following_stores_cards(_me)
   WHERE title IN ('Private Sold','Demo Sold','Cancelled Card','Expired Unsold');
  IF _cnt <> 0 THEN RAISE EXCEPTION 'expected private/demo/cancelled/expired-unsold hidden, got %', _cnt; END IF;

  -- 6. Price drop on now-sold listing stays visible with detail.sold = true
  SELECT (detail->>'sold')::boolean INTO _flag FROM public.following_stores_cards(_me) WHERE kind='price_drop' AND title='Jinbe Sold BuyNow';
  IF _flag IS DISTINCT FROM true THEN RAISE EXCEPTION 'expected sold price_drop detail.sold=true, got %', _flag; END IF;

  -- 7. Live sale show has flex = false; public Flex Live has flex = true; private Flex hidden
  SELECT (detail->>'flex')::boolean INTO _flag FROM public.following_stores_cards(_me) WHERE kind='live_show' AND title='One Piece Rip';
  IF _flag IS DISTINCT FROM false THEN RAISE EXCEPTION 'expected live sale flex=false, got %', _flag; END IF;
  SELECT (detail->>'flex')::boolean INTO _flag FROM public.following_stores_cards(_me) WHERE kind='live_show' AND title='Flex Hangout';
  IF _flag IS DISTINCT FROM true THEN RAISE EXCEPTION 'expected public Flex Live flex=true, got %', _flag; END IF;
  SELECT count(*) INTO _cnt FROM public.following_stores_cards(_me) WHERE title='Private Flex';
  IF _cnt <> 0 THEN RAISE EXCEPTION 'expected private Flex hidden, got %', _cnt; END IF;

  -- 8. community_activity_current keeps sold public merchandise and hides private/reserved/expired-unsold
  SELECT count(*) INTO _cnt FROM public.posts p WHERE public.community_activity_current(p);
  IF _cnt <> 3 THEN RAISE EXCEPTION 'expected 3 visible merchandise posts (active + 2 sold), got %', _cnt; END IF;

  RAISE NOTICE 'ok all 12 checks passed';
END $$;