-- Account deactivation (review candidate, NOT applied to the live database).
-- Reversible, separate from deletion. Nothing is deleted: orders, refunds, disputes, amounts owed, moderation
-- evidence and every other record stay exactly as they are. Deactivation never touches a suspension or restriction.
-- Two new tables, four new functions, two read rules; replaces two live search functions (see live-hashes.txt).

CREATE TABLE IF NOT EXISTS public.account_deactivations (
  user_id uuid PRIMARY KEY,
  deactivated_at timestamptz NOT NULL DEFAULT now(),
  reason text CHECK (reason IS NULL OR length(reason) <= 500),
  -- The listings this step hid, so reactivation restores only those and never anything the member hid themselves.
  hidden_listing_ids uuid[] NOT NULL DEFAULT '{}'
);
COMMENT ON TABLE public.account_deactivations IS 'One row while a member''s account is deactivated. Written only by account_deactivate / account_reactivate.';

CREATE TABLE IF NOT EXISTS public.account_deactivation_history (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('deactivated', 'reactivated')),
  at timestamptz NOT NULL DEFAULT now(),
  listings_hidden integer NOT NULL DEFAULT 0,
  listings_restored integer NOT NULL DEFAULT 0,
  note text
);
CREATE INDEX IF NOT EXISTS account_deactivation_history_user ON public.account_deactivation_history (user_id, id DESC);
COMMENT ON TABLE public.account_deactivation_history IS 'Permanent record of every deactivation and reactivation. Rows are never changed or removed.';

CREATE OR REPLACE FUNCTION public.account_deactivation_history_permanent() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN RAISE EXCEPTION 'The deactivation record is permanent'; END $$;
DROP TRIGGER IF EXISTS account_deactivation_history_permanent ON public.account_deactivation_history;
CREATE TRIGGER account_deactivation_history_permanent BEFORE UPDATE OR DELETE ON public.account_deactivation_history
  FOR EACH ROW EXECUTE FUNCTION public.account_deactivation_history_permanent();

REVOKE ALL ON public.account_deactivations, public.account_deactivation_history FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.account_deactivations, public.account_deactivation_history TO authenticated;
GRANT ALL ON public.account_deactivations, public.account_deactivation_history TO service_role;
ALTER TABLE public.account_deactivations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.account_deactivation_history ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Members read their own deactivation" ON public.account_deactivations;
CREATE POLICY "Members read their own deactivation" ON public.account_deactivations
  FOR SELECT TO authenticated USING (user_id = (select auth.uid()));
DROP POLICY IF EXISTS "Members read their own deactivation history" ON public.account_deactivation_history;
CREATE POLICY "Members read their own deactivation history" ON public.account_deactivation_history
  FOR SELECT TO authenticated USING (user_id = (select auth.uid()));

-- Yes or no for one account. Open to everyone because a profile page has to say "this account is deactivated".
CREATE OR REPLACE FUNCTION public.account_is_deactivated(_user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS (SELECT 1 FROM public.account_deactivations d WHERE d.user_id = _user)
$$;
REVOKE ALL ON FUNCTION public.account_is_deactivated(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.account_is_deactivated(uuid) TO anon, authenticated, service_role;

-- What must be finished first, so other people's money and bids are never left hanging.
CREATE OR REPLACE FUNCTION public.account_deactivation_blockers(_user uuid) RETURNS text[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT array_remove(ARRAY[
    CASE WHEN EXISTS (SELECT 1 FROM public.live_streams s WHERE s.seller_id = _user AND s.status IN ('live', 'paused')) THEN 'live_show' END,
    CASE WHEN EXISTS (SELECT 1 FROM public.listings l WHERE l.seller_id = _user AND l.is_auction AND l.auction_status = 'active'
                        AND l.top_bidder_id IS NOT NULL AND (l.auction_ends_at IS NULL OR l.auction_ends_at > now())) THEN 'auction_with_bids' END,
    CASE WHEN EXISTS (SELECT 1 FROM public.listings l WHERE l.top_bidder_id = _user AND l.is_auction AND l.auction_status = 'active'
                        AND (l.auction_ends_at IS NULL OR l.auction_ends_at > now())) THEN 'leading_bid' END,
    CASE WHEN EXISTS (SELECT 1 FROM public.orders o WHERE o.seller_id = _user AND o.paid_at IS NOT NULL AND o.shipped_at IS NULL
                        AND o.delivered_at IS NULL AND o.buyer_received_at IS NULL AND o.status NOT IN ('cancelled', 'refunded')) THEN 'orders_to_ship' END
  ], NULL)
$$;

CREATE OR REPLACE FUNCTION public.account_deactivate(_user uuid, _reason text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE blockers text[]; hidden uuid[];
BEGIN
  IF _user IS NULL THEN RAISE EXCEPTION 'A member is required'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('account_deactivation:' || _user::text, 0));
  IF EXISTS (SELECT 1 FROM public.account_deactivations WHERE user_id = _user) THEN
    RETURN jsonb_build_object('ok', true, 'already', true);
  END IF;
  blockers := public.account_deactivation_blockers(_user);
  IF cardinality(blockers) > 0 THEN
    RETURN jsonb_build_object('ok', false, 'blockers', to_jsonb(blockers));
  END IF;
  -- Items stop being offered for sale; they are hidden, not ended, and come back on reactivation.
  WITH changed AS (
    UPDATE public.listings SET visibility = 'private'
    WHERE seller_id = _user AND visibility = 'public' AND auction_status = 'active'
    RETURNING id)
  SELECT coalesce(array_agg(id ORDER BY id), '{}') INTO hidden FROM changed;
  INSERT INTO public.account_deactivations (user_id, reason, hidden_listing_ids) VALUES (_user, nullif(btrim(left(coalesce(_reason, ''), 500)), ''), hidden);
  INSERT INTO public.account_deactivation_history (user_id, action, listings_hidden) VALUES (_user, 'deactivated', cardinality(hidden));
  RETURN jsonb_build_object('ok', true, 'already', false, 'listings_hidden', cardinality(hidden));
END $$;

CREATE OR REPLACE FUNCTION public.account_reactivate(_user uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE d public.account_deactivations%ROWTYPE; restored integer := 0; kept text := NULL;
BEGIN
  IF _user IS NULL THEN RAISE EXCEPTION 'A member is required'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('account_deactivation:' || _user::text, 0));
  SELECT * INTO d FROM public.account_deactivations WHERE user_id = _user;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', true, 'already', true); END IF;
  -- Coming back never lifts a suspension or a selling limit: while one applies, the items simply stay hidden.
  IF public.is_user_suspended(_user) OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = _user AND p.selling_restricted_until > now()) THEN
    kept := 'Items stay hidden while a suspension or selling limit applies';
  ELSE
    BEGIN
      WITH changed AS (
        UPDATE public.listings SET visibility = 'public'
        WHERE id = ANY (d.hidden_listing_ids) AND seller_id = _user AND visibility = 'private' AND auction_status = 'active'
        RETURNING 1)
      SELECT count(*) INTO restored FROM changed;
    EXCEPTION WHEN OTHERS THEN
      -- Any selling rule that refuses the items keeps them hidden; the member is still reactivated.
      restored := 0; kept := 'Items stay hidden: ' || left(SQLERRM, 200);
    END;
  END IF;
  DELETE FROM public.account_deactivations WHERE user_id = _user;
  INSERT INTO public.account_deactivation_history (user_id, action, listings_restored, note) VALUES (_user, 'reactivated', restored, kept);
  RETURN jsonb_build_object('ok', true, 'already', false, 'listings_restored', restored, 'listings_kept_hidden', kept IS NOT NULL);
END $$;

-- Only the server (after confirming the member's identity) may run these; a browser cannot.
REVOKE ALL ON FUNCTION public.account_deactivation_blockers(uuid), public.account_deactivate(uuid, text), public.account_reactivate(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.account_deactivation_blockers(uuid), public.account_deactivate(uuid, text), public.account_reactivate(uuid) TO service_role;

-- Social visibility: posts and Stories of a deactivated account are hidden from everyone but the member and
-- the Owner/Admins (moderation evidence stays reviewable). Added on top of the existing rules; none is replaced.
-- Two rules, one per kind of visitor (Dec 12 2026): signed-out visitors cannot run the staff-role check, so a single
-- rule naming it refused every signed-out read of this table.
DROP POLICY IF EXISTS "Deactivated accounts are hidden" ON public.posts;
DROP POLICY IF EXISTS "Deactivated accounts are hidden from visitors" ON public.posts;
CREATE POLICY "Deactivated accounts are hidden from visitors" ON public.posts AS RESTRICTIVE FOR SELECT TO anon
  USING (NOT public.account_is_deactivated(user_id));
CREATE POLICY "Deactivated accounts are hidden" ON public.posts AS RESTRICTIVE FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()) OR NOT public.account_is_deactivated(user_id)
         OR public.has_role((select auth.uid()), 'admin'::app_role) OR public.has_role((select auth.uid()), 'owner'::app_role));
-- Two rules, one per kind of visitor (Dec 12 2026): signed-out visitors cannot run the staff-role check, so a single
-- rule naming it refused every signed-out read of this table.
DROP POLICY IF EXISTS "Deactivated accounts are hidden" ON public.stories;
DROP POLICY IF EXISTS "Deactivated accounts are hidden from visitors" ON public.stories;
CREATE POLICY "Deactivated accounts are hidden from visitors" ON public.stories AS RESTRICTIVE FOR SELECT TO anon
  USING (NOT public.account_is_deactivated(user_id));
CREATE POLICY "Deactivated accounts are hidden" ON public.stories AS RESTRICTIVE FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()) OR NOT public.account_is_deactivated(user_id)
         OR public.has_role((select auth.uid()), 'admin'::app_role) OR public.has_role((select auth.uid()), 'owner'::app_role));

-- Discovery: the two member searches leave deactivated accounts out. Bodies are the live ones plus one line each.
CREATE OR REPLACE FUNCTION public.search_public_profiles(_query text, _limit integer DEFAULT 10)
 RETURNS TABLE(id uuid, username text, avatar_url text, is_seller boolean, seller_status text)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  WITH q AS (SELECT replace(replace(replace(btrim(coalesce(_query,'')), '\', '\\'), '%', '\%'), '_', '\_') AS v)
  SELECT p.id, p.username, p.avatar_url, p.is_seller, p.seller_status
  FROM public.profiles p, q
  WHERE length(q.v) >= 1 AND p.username ILIKE '%' || q.v || '%'
    AND (auth.uid() IS NOT NULL OR p.is_seller IS TRUE)
    AND public.social_users_unblocked(p.id)
    AND NOT public.account_is_deactivated(p.id)
  LIMIT GREATEST(1, LEAST(_limit, 25))
$function$;

CREATE OR REPLACE FUNCTION public.search_users(_query text, _limit integer DEFAULT 25)
 RETURNS TABLE(id uuid, username text, avatar_url text, shop_name text, full_name text, is_seller boolean, seller_status text, live_verified boolean, follower_count bigint)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  WITH q AS (SELECT replace(replace(replace(btrim(coalesce(_query,'')), '\', '\\'), '%', '\%'), '_', '\_') AS v)
  SELECT p.id, p.username, p.avatar_url, p.shop_name, NULL::text,
         p.is_seller, p.seller_status, p.live_verified,
         COALESCE((SELECT count(*) FROM public.follows f WHERE f.followee_id = p.id), 0)
  FROM public.profiles p, q
  WHERE length(q.v) >= 2
    AND (p.username ILIKE '%' || q.v || '%' OR p.shop_name ILIKE '%' || q.v || '%')
    AND (auth.uid() IS NOT NULL OR p.is_seller IS TRUE)
    AND public.social_users_unblocked(p.id)
    AND NOT public.account_is_deactivated(p.id)
  ORDER BY
    CASE WHEN p.username ILIKE q.v || '%' THEN 0
         WHEN p.shop_name ILIKE q.v || '%' THEN 1
         ELSE 2 END,
    p.username
  LIMIT GREATEST(1, LEAST(coalesce(_limit, 25), 25))
$function$;
