-- Undo for the rehearsal and for production alike: nothing here removes a record. The replaced steps go back to
-- their previous text and the added steps are removed. Offers a buyer countered stay as ordinary pending offers.
DROP TRIGGER IF EXISTS community_vault_setting_activity ON public.vault_settings;
DROP FUNCTION IF EXISTS public.community_vault_setting_activity();
CREATE OR REPLACE FUNCTION public.community_activity_current(_post public.posts)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF _post.activity_kind IS NULL THEN RETURN true; END IF;
  IF NOT public.community_activity_preference(_post.user_id,_post.activity_kind) THEN RETURN false; END IF;
  CASE _post.activity_kind
    WHEN 'vault_announcement' THEN RETURN EXISTS(SELECT 1 FROM public.vault_cards v WHERE v.user_id=_post.user_id AND v.visibility='public' AND NOT COALESCE(v.is_demo,false) AND NOT COALESCE(v.is_sold,false));
    WHEN 'vault_item' THEN RETURN EXISTS(SELECT 1 FROM public.vault_cards v WHERE v.id=_post.activity_source_id AND v.user_id=_post.user_id AND v.visibility='public' AND NOT COALESCE(v.is_demo,false) AND NOT COALESCE(v.is_sold,false));
    WHEN 'trade' THEN RETURN EXISTS(SELECT 1 FROM public.vault_cards v WHERE v.id=_post.activity_source_id AND v.user_id=_post.user_id AND v.visibility='public' AND v.accept_trades IS TRUE AND v.collection_only IS NOT TRUE AND NOT COALESCE(v.is_demo,false) AND NOT COALESCE(v.is_sold,false));
    WHEN 'show' THEN RETURN EXISTS(SELECT 1 FROM public.scheduled_shows s WHERE s.id=_post.activity_source_id AND s.seller_id=_post.user_id AND s.scheduled_for>now());
    WHEN 'seller' THEN RETURN EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=_post.user_id AND p.is_seller IS TRUE AND p.seller_status='approved' AND NOT COALESCE(p.is_demo,false));
    WHEN 'achievement' THEN RETURN EXISTS(SELECT 1 FROM public.user_achievements u JOIN public.achievements a ON a.id=u.achievement_id WHERE u.id=_post.activity_source_id AND u.user_id=_post.user_id AND NOT COALESCE(a.is_secret,false) AND lower(COALESCE(a.category,''))<>'arena' AND lower(a.slug) NOT LIKE 'arena%');
    WHEN 'merchandise' THEN RETURN EXISTS(SELECT 1 FROM public.listings l WHERE l.id=_post.activity_source_id AND l.seller_id=_post.user_id AND public.community_listing_public(l));
    ELSE RETURN false;
  END CASE;
END $$;
CREATE OR REPLACE FUNCTION public.community_vault_activity() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE _public boolean; _trade boolean; _entered boolean; _other boolean;
BEGIN
  IF TG_OP='DELETE' THEN PERFORM public.touch_community_activity(OLD.user_id,OLD.id); RETURN OLD; END IF;
  _public := NEW.visibility='public' AND NOT COALESCE(NEW.is_demo,false) AND NOT COALESCE(NEW.is_sold,false);
  _trade := NEW.accept_trades IS TRUE AND NEW.collection_only IS NOT TRUE;
  IF TG_OP='UPDATE' THEN PERFORM public.touch_community_activity(NEW.user_id,NEW.id); END IF;
  _entered := TG_OP='INSERT' OR OLD.visibility IS DISTINCT FROM NEW.visibility OR OLD.is_demo IS DISTINCT FROM NEW.is_demo OR OLD.is_sold IS DISTINCT FROM NEW.is_sold;
  IF _public AND _entered THEN
    SELECT EXISTS(SELECT 1 FROM public.vault_cards v WHERE v.user_id=NEW.user_id AND v.id<>NEW.id AND v.visibility='public' AND NOT COALESCE(v.is_demo,false) AND NOT COALESCE(v.is_sold,false)) INTO _other;
    IF NOT _other THEN PERFORM public.publish_community_activity(NEW.user_id,'vault_announcement',NEW.user_id,'{{username}} just made their Vault public!',NULL); END IF;
    -- One action that both shares and opens an item to trade makes one item post, not two.
    PERFORM public.publish_community_activity(NEW.user_id,CASE WHEN _trade THEN 'trade' ELSE 'vault_item' END,NEW.id,
      CASE WHEN _trade THEN 'An item was made available for trade: ' ELSE 'An item was added to a public Vault: ' END||NEW.name,NEW.image_url);
  ELSIF _public AND _trade AND TG_OP='UPDATE' AND (OLD.accept_trades IS NOT TRUE OR OLD.collection_only IS TRUE) THEN
    PERFORM public.publish_community_activity(NEW.user_id,'trade',NEW.id,'An item was made available for trade: '||NEW.name,NEW.image_url);
  END IF;
  RETURN NEW;
END $$;
DROP FUNCTION IF EXISTS public.community_vault_open(uuid);
DROP FUNCTION IF EXISTS public.buyer_counter_listing_offer(uuid, numeric);
CREATE OR REPLACE FUNCTION public.seller_counter_listing_offer(_offer_id uuid, _amount numeric) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE me uuid := auth.uid(); o public.offers; l record; win interval;
BEGIN
  IF me IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'sign_in'); END IF;
  -- Listing first, then the offer: the same order as accepting, buying and releasing, so they queue.
  SELECT x.id, x.closed_at, x.accepts_offers, x.channel INTO l FROM public.listings x WHERE x.id = (SELECT listing_id FROM public.offers WHERE id = _offer_id) FOR UPDATE;
  SELECT * INTO o FROM public.offers WHERE id = _offer_id FOR UPDATE;
  IF NOT FOUND OR o.seller_id <> me THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_found'); END IF;
  IF o.status <> 'pending' THEN RETURN jsonb_build_object('ok', false, 'reason', 'closed'); END IF;
  IF o.expires_at <= now() THEN RETURN jsonb_build_object('ok', false, 'reason', 'expired'); END IF;
  IF l.closed_at IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'listing_closed'); END IF;
  IF public.listing_units_free(o.listing_id) < 1 THEN RETURN jsonb_build_object('ok', false, 'reason', 'being_purchased'); END IF;
  IF _amount IS NULL OR round(_amount, 2) <= o.amount OR _amount > 1000000 THEN RETURN jsonb_build_object('ok', false, 'reason', 'counter_must_be_higher'); END IF;
  win := least(greatest(o.expires_at - o.created_at, interval '1 hour'), interval '24 hours');   -- the length the buyer chose
  UPDATE public.offers SET status = 'countered', counter_amount = round(_amount, 2), buyer_agreed_at = NULL, expires_at = now() + win WHERE id = o.id;
  BEGIN PERFORM public.notify_user(_user_id => o.buyer_id, _type => 'offer', _category => 'bids', _body => 'The seller sent a counteroffer of $' || to_char(round(_amount, 2), 'FM999999990.00') || '. It expires in ' || CASE WHEN win >= interval '2 hours' THEN round(extract(epoch FROM win) / 3600)::text || ' hours' WHEN win >= interval '1 hour' THEN '1 hour' ELSE round(extract(epoch FROM win) / 60)::text || ' minutes' END || '. Accepting it holds the item for you and starts your payment window.', _link => '/market/' || o.listing_id::text);
  EXCEPTION WHEN OTHERS THEN NULL; END;
  RETURN jsonb_build_object('ok', true, 'status', 'countered', 'expires_at', now() + win);
END $$;
CREATE OR REPLACE FUNCTION public.offer_history_record() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE me uuid := auth.uid(); ev text; amt bigint; prev bigint; b uuid; s uuid; who text;
BEGIN
  IF TG_TABLE_NAME = 'offers' THEN
    b := NEW.buyer_id; s := NEW.seller_id; amt := round(NEW.amount * 100);
    IF TG_OP = 'INSERT' THEN ev := 'offered';
    ELSIF NEW.status IS DISTINCT FROM OLD.status OR NEW.counter_amount IS DISTINCT FROM OLD.counter_amount THEN
      ev := CASE NEW.status WHEN 'countered' THEN 'seller_countered' WHEN 'accepted' THEN 'accepted' WHEN 'rejected' THEN 'declined'
                            WHEN 'cancelled' THEN CASE WHEN OLD.status = 'accepted' THEN 'released' ELSE 'withdrawn' END
                            WHEN 'expired' THEN CASE WHEN OLD.status = 'accepted' THEN 'released' ELSE 'expired' END END;
      IF NEW.status = 'countered' THEN amt := round(NEW.counter_amount * 100); prev := round(OLD.amount * 100);
      ELSIF NEW.amount IS DISTINCT FROM OLD.amount THEN prev := round(OLD.amount * 100); END IF;
    END IF;
  ELSE
    b := NEW.buyer_id; s := NEW.owner_id; amt := NEW.amount_cents;
    IF TG_OP = 'INSERT' THEN ev := 'offered';
    ELSIF NEW.paid_at IS NOT NULL AND OLD.paid_at IS NULL THEN ev := 'paid';
    ELSIF NEW.status IS DISTINCT FROM OLD.status OR NEW.counter_cents IS DISTINCT FROM OLD.counter_cents OR NEW.amount_cents IS DISTINCT FROM OLD.amount_cents THEN
      ev := CASE NEW.status WHEN 'countered' THEN CASE WHEN NEW.turn = 'buyer' THEN 'seller_countered' ELSE 'buyer_countered' END
                            WHEN 'accepted' THEN 'accepted' WHEN 'declined' THEN 'declined'
                            WHEN 'cancelled' THEN CASE WHEN OLD.status = 'accepted' THEN 'released' ELSE 'withdrawn' END
                            WHEN 'expired' THEN CASE WHEN OLD.status = 'accepted' THEN 'released' ELSE 'expired' END END;
      IF NEW.status = 'countered' AND NEW.turn = 'buyer' THEN amt := NEW.counter_cents; prev := OLD.amount_cents;
      ELSIF NEW.amount_cents IS DISTINCT FROM OLD.amount_cents THEN prev := OLD.amount_cents; END IF;
    END IF;
  END IF;
  IF ev IS NULL THEN RETURN NULL; END IF;
  who := CASE WHEN ev IN ('expired', 'released', 'paid') OR me IS NULL THEN 'system' WHEN me = b THEN 'buyer' WHEN me = s THEN 'seller' ELSE 'system' END;
  INSERT INTO public.offer_history(offer_kind, offer_id, buyer_id, seller_id, event, by_role, amount_cents, previous_cents, expires_at)
  VALUES (CASE WHEN TG_TABLE_NAME = 'offers' THEN 'listing' ELSE 'vault' END, NEW.id, b, s, ev, who, amt, prev,
          CASE WHEN ev IN ('offered', 'seller_countered', 'buyer_countered') THEN NEW.expires_at END);
  RETURN NULL;
END $$;
DROP FUNCTION IF EXISTS public.listing_offer_window(uuid);
