-- REVIEW CANDIDATE ONLY. Vault hearts and availability notices (item 8).
-- Hearts belong to the Vault item, so they stay when the item becomes a Marketplace listing.
CREATE TABLE public.vault_card_hearts (
  card_id uuid NOT NULL REFERENCES public.vault_cards(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (card_id, user_id));                       -- one heart per member per item
CREATE INDEX vault_card_hearts_user_recent ON public.vault_card_hearts (user_id, created_at DESC);
CREATE TABLE public.vault_heart_notices (
  card_id uuid NOT NULL REFERENCES public.vault_cards(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('offers_open', 'listed')),
  sent_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (card_id, user_id, kind));                  -- at most one notice of a kind per member per item per 7 days
REVOKE ALL ON public.vault_card_hearts, public.vault_heart_notices FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.vault_card_hearts, public.vault_heart_notices TO service_role;
ALTER TABLE public.vault_card_hearts ENABLE ROW LEVEL SECURITY; ALTER TABLE public.vault_card_hearts FORCE ROW LEVEL SECURITY;
ALTER TABLE public.vault_heart_notices ENABLE ROW LEVEL SECURITY; ALTER TABLE public.vault_heart_notices FORCE ROW LEVEL SECURITY;
-- No browser rules on purpose: hearts are read and written only through the functions below.

-- May this person (NULL = signed-out visitor) see this owner's item? Same answer as the two row rules on
-- vault_cards (the owner's Vault setting AND the item's own setting) plus blocks, for any named viewer.
CREATE FUNCTION public.vault_card_visible_to(_owner uuid, _visibility text, _viewer uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE WHEN _viewer IS NOT NULL AND _viewer = _owner THEN true ELSE
    (_viewer IS NULL OR NOT EXISTS (SELECT 1 FROM public.user_blocks b
        WHERE (b.blocker_id = _owner AND b.blocked_id = _viewer) OR (b.blocker_id = _viewer AND b.blocked_id = _owner)))
    AND EXISTS (SELECT 1 FROM public.vault_settings vs WHERE vs.user_id = _owner AND (
           vs.visibility = 'public'
        OR (vs.visibility = 'followers' AND EXISTS (SELECT 1 FROM public.follows f WHERE f.follower_id = _viewer AND f.followee_id = _owner))
        OR (vs.visibility = 'friends' AND EXISTS (SELECT 1 FROM public.story_close_friends s WHERE s.owner_id = _owner AND s.friend_id = _viewer))))
    AND CASE _visibility
          WHEN 'public' THEN true
          WHEN 'followers' THEN EXISTS (SELECT 1 FROM public.follows f WHERE f.follower_id = _viewer AND f.followee_id = _owner)
          WHEN 'friends' THEN EXISTS (SELECT 1 FROM public.story_close_friends s WHERE s.owner_id = _owner AND s.friend_id = _viewer)
          ELSE false END
  END $$;
REVOKE ALL ON FUNCTION public.vault_card_visible_to(uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.vault_card_visible_to(uuid, text, uuid) TO service_role;

CREATE FUNCTION public.set_vault_heart(_card_id uuid, _on boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE me uuid := auth.uid(); c record; n integer;
BEGIN
  IF me IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'sign_in'); END IF;
  SELECT v.id, v.user_id, v.visibility, v.is_sold, v.is_demo INTO c FROM public.vault_cards v WHERE v.id = _card_id;
  IF NOT FOUND OR coalesce(c.is_demo, false) OR coalesce(c.is_sold, false)
     OR NOT public.vault_card_visible_to(c.user_id, c.visibility, me) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_visible');      -- a hidden item and a missing item look the same
  END IF;
  IF c.user_id = me THEN RETURN jsonb_build_object('ok', false, 'reason', 'own_item'); END IF;
  IF public.is_user_suspended(me) THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_allowed'); END IF;
  IF _on THEN
    IF NOT EXISTS (SELECT 1 FROM public.vault_card_hearts h WHERE h.card_id = _card_id AND h.user_id = me) THEN
      SELECT count(*) INTO n FROM public.vault_card_hearts h WHERE h.user_id = me AND h.created_at > now() - interval '1 hour';
      IF n >= 120 THEN RETURN jsonb_build_object('ok', false, 'reason', 'slow_down'); END IF;
      INSERT INTO public.vault_card_hearts(card_id, user_id) VALUES (_card_id, me) ON CONFLICT DO NOTHING;
    END IF;
  ELSE
    DELETE FROM public.vault_card_hearts h WHERE h.card_id = _card_id AND h.user_id = me;
  END IF;
  SELECT count(*) INTO n FROM public.vault_card_hearts h WHERE h.card_id = _card_id;
  RETURN jsonb_build_object('ok', true, 'hearts', n, 'hearted', _on);
END $$;
REVOKE ALL ON FUNCTION public.set_vault_heart(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_vault_heart(uuid, boolean) TO authenticated, service_role;

-- Heart counts for items the caller may see; items they may not see are simply absent.
CREATE FUNCTION public.vault_heart_summary(_card_ids uuid[]) RETURNS TABLE (card_id uuid, hearts integer, mine boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT c.id,
         (SELECT count(*)::integer FROM public.vault_card_hearts h WHERE h.card_id = c.id),
         EXISTS (SELECT 1 FROM public.vault_card_hearts h WHERE h.card_id = c.id AND h.user_id = (SELECT auth.uid()))
  FROM public.vault_cards c
  WHERE c.id = ANY (_card_ids[1:500]) AND NOT coalesce(c.is_demo, false)
    AND public.vault_card_visible_to(c.user_id, c.visibility, (SELECT auth.uid())) $$;
REVOKE ALL ON FUNCTION public.vault_heart_summary(uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.vault_heart_summary(uuid[]) TO anon, authenticated, service_role;

-- When an item starts accepting offers, or is listed for sale, tell the members who hearted it:
-- only those who can still see it, once per 7 days, respecting their notification settings (notify_user does),
-- and never letting a failed notice undo the owner's change.
CREATE FUNCTION public.vault_heart_availability_notice() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _kind text; h record; claimed integer; owner_name text; _body text; _link text;
BEGIN
  IF coalesce(NEW.is_sold, false) OR coalesce(NEW.is_demo, false) THEN RETURN NEW; END IF;
  IF NEW.listed_listing_id IS NOT NULL AND OLD.listed_listing_id IS NULL THEN _kind := 'listed';
  ELSIF coalesce(NEW.accept_offers, false) AND NOT coalesce(OLD.accept_offers, false) THEN _kind := 'offers_open';
  ELSE RETURN NEW; END IF;
  SELECT p.username INTO owner_name FROM public.profiles p WHERE p.id = NEW.user_id;
  _body := CASE _kind WHEN 'listed' THEN 'An item you hearted is now for sale: ' ELSE 'An item you hearted is now accepting offers: ' END || left(NEW.name, 80);
  _link := CASE WHEN NEW.listed_listing_id IS NOT NULL THEN '/market/' || NEW.listed_listing_id::text
                WHEN owner_name IS NOT NULL THEN '/@' || owner_name ELSE '/discover' END;
  FOR h IN SELECT x.user_id FROM public.vault_card_hearts x WHERE x.card_id = NEW.id ORDER BY x.created_at LIMIT 500 LOOP
    BEGIN
      IF public.vault_card_visible_to(NEW.user_id, NEW.visibility, h.user_id) THEN
        INSERT INTO public.vault_heart_notices AS n (card_id, user_id, kind) VALUES (NEW.id, h.user_id, _kind)
          ON CONFLICT (card_id, user_id, kind) DO UPDATE SET sent_at = now() WHERE n.sent_at < now() - interval '7 days';
        GET DIAGNOSTICS claimed = ROW_COUNT;
        IF claimed = 1 THEN
          PERFORM public.notify_user(_user_id => h.user_id, _type => 'listing', _category => 'social', _body => _body, _link => _link);
        END IF;
      END IF;
    EXCEPTION WHEN OTHERS THEN NULL;
    END;
  END LOOP;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.vault_heart_availability_notice() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER trg_vault_heart_availability AFTER UPDATE OF accept_offers, listed_listing_id ON public.vault_cards
  FOR EACH ROW EXECUTE FUNCTION public.vault_heart_availability_notice();
