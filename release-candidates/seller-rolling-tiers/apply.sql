-- Seller rolling selling fee tiers with selling rate protection (Owner directive, Dec 17 2026). PREPARED, NOT ACTIVE.
-- Replaces the monthly package, which was never applied. Adds new tables, new functions, one index on orders and the
-- new default rate for FUTURE new-seller promotion enrollments. It replaces no live function and changes no existing
-- row: the weekly allocator, its history and every fee already charged stay exactly as they are. Nothing here is
-- called by the app until the Owner approves activation (src/lib/sellerTiers.ts SELLER_TIERS_ACTIVE).
--
-- Rule: each eligible delivered sale counts toward a seller's qualifying balance for 30 days (720 hours) from its
-- delivery. Reaching a threshold unlocks the tier at once and protects that selling rate for 30 days. Sales that
-- expire during protection do not raise the fee. A higher tier reached during protection starts a new 30 days. When
-- protection ends the balance is reassessed: still qualifying renews it for 30 days, otherwise the seller moves to the
-- tier the balance earns. Marketplace and Live count together, every category alike.
--   Standard 8% from $0 | Bronze 7% from $15,000 | Silver 6% from $35,000 | Gold 5% from $65,000
--   Platinum 4.5% from $100,000 | Diamond 4% from $150,000 | Elite 3% from $200,000 (automatic, no invitation)
-- Shipping, tax, cancelled, refunded, disputed, giveaway, company retail and staff-excluded (fraud) orders do not count.

CREATE FUNCTION public.seller_tier_for(_eligible_cents bigint, OUT tier_name text, OUT tier_rate_bps int, OUT tier_rank int)
LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT t.n, t.r, t.k FROM (VALUES ('standard',0::bigint,800,0),('bronze',1500000,700,1),('silver',3500000,600,2),('gold',6500000,500,3),
                                    ('platinum',10000000,450,4),('diamond',15000000,400,5),('elite',20000000,300,6)) AS t(n, m, r, k)
  WHERE t.m <= GREATEST(coalesce(_eligible_cents, 0), 0) ORDER BY t.m DESC LIMIT 1 $$;

CREATE FUNCTION public.seller_tier_rank(_tier text) RETURNS int LANGUAGE sql IMMUTABLE SET search_path = public AS
$$ SELECT CASE _tier WHEN 'bronze' THEN 1 WHEN 'silver' THEN 2 WHEN 'gold' THEN 3 WHEN 'platinum' THEN 4 WHEN 'diamond' THEN 5 WHEN 'elite' THEN 6 ELSE 0 END $$;

-- Where each seller stands now. One line per seller; every change is also written to the permanent history below.
CREATE TABLE public.seller_tier_status (
  seller_id uuid PRIMARY KEY,
  tier text NOT NULL CHECK (tier IN ('standard','bronze','silver','gold','platinum','diamond','elite')),
  rate_bps int NOT NULL CHECK (rate_bps BETWEEN 300 AND 800),
  earned_at timestamptz NOT NULL,
  protected_until timestamptz,
  evaluated_at timestamptz NOT NULL,
  rolling_cents bigint NOT NULL DEFAULT 0 CHECK (rolling_cents >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX seller_tier_status_review ON public.seller_tier_status (protected_until) WHERE protected_until IS NOT NULL;

-- Permanent qualification and rate history.
CREATE TABLE public.seller_tier_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  at timestamptz NOT NULL,
  kind text NOT NULL CHECK (kind IN ('start','upgrade','renewal','downgrade','protection_removed')),
  from_tier text, to_tier text NOT NULL,
  from_rate_bps int, to_rate_bps int NOT NULL,
  rolling_cents bigint NOT NULL,
  protected_until timestamptz,
  note text,
  actor_id uuid,
  request_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT seller_tier_events_request UNIQUE (request_id)
);
CREATE INDEX seller_tier_events_seller ON public.seller_tier_events (seller_id, at DESC);

-- Orders a staff review removed from qualification (fraud). Permanent.
CREATE TABLE public.seller_tier_excluded_orders (
  order_id uuid PRIMARY KEY,
  seller_id uuid NOT NULL,
  reason text NOT NULL CHECK (length(btrim(reason)) >= 10),
  excluded_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX seller_tier_excluded_orders_seller ON public.seller_tier_excluded_orders (seller_id);

-- Invitation-only personal agreements. Only the Owner writes them, each with a reason; never above the Standard rate.
CREATE TABLE public.seller_custom_rates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL,
  rate_bps int NOT NULL CHECK (rate_bps BETWEEN 0 AND 800),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz,
  reason text NOT NULL CHECK (length(btrim(reason)) >= 10),
  request_id uuid NOT NULL,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  revoked_by uuid,
  revoke_reason text,
  CONSTRAINT seller_custom_rates_period CHECK (ends_at IS NULL OR ends_at > starts_at),
  CONSTRAINT seller_custom_rates_request UNIQUE (request_id)
);
CREATE INDEX seller_custom_rates_seller ON public.seller_custom_rates (seller_id, starts_at DESC);

-- The fee applied to each order under the tier rule, kept for good so a past sale always shows the rate it was charged.
CREATE TABLE public.seller_fee_allocations (
  order_id uuid NOT NULL,
  seller_id uuid NOT NULL,
  sale_cents bigint NOT NULL CHECK (sale_cents >= 0),
  rate_bps int NOT NULL CHECK (rate_bps BETWEEN 0 AND 800),
  rate_source text NOT NULL CHECK (rate_source IN ('tier','custom')),
  tier text NOT NULL,
  fee_cents bigint NOT NULL CHECK (fee_cents >= 0),
  rated_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT seller_fee_allocations_pkey PRIMARY KEY (order_id)
);
CREATE INDEX seller_fee_allocations_seller ON public.seller_fee_allocations (seller_id, rated_at DESC);

-- One advance notice per seller, kind and protection period, so a reminder is never sent twice.
CREATE TABLE public.seller_tier_notices (
  seller_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('near_upgrade','at_risk','upgraded','renewed','changed')),
  ref text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT seller_tier_notices_pkey PRIMARY KEY (seller_id, kind, ref)
);

-- Rolling balances are read by seller and delivery time.
CREATE INDEX IF NOT EXISTS orders_seller_delivered_idx ON public.orders (seller_id, delivered_at) WHERE delivered_at IS NOT NULL;

ALTER TABLE public.seller_tier_status ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seller_tier_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seller_tier_excluded_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seller_custom_rates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seller_fee_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seller_tier_notices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.seller_tier_status, public.seller_tier_events, public.seller_tier_excluded_orders, public.seller_custom_rates, public.seller_fee_allocations, public.seller_tier_notices FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.seller_tier_status, public.seller_tier_events, public.seller_tier_excluded_orders, public.seller_custom_rates, public.seller_fee_allocations TO authenticated;
GRANT ALL ON public.seller_tier_status, public.seller_tier_events, public.seller_tier_excluded_orders, public.seller_custom_rates, public.seller_fee_allocations, public.seller_tier_notices TO service_role;
CREATE POLICY "Seller reads own tier, Owner reads all" ON public.seller_tier_status FOR SELECT TO authenticated
  USING (seller_id = (SELECT auth.uid()) OR (SELECT public.has_role((SELECT auth.uid()), 'owner')));
CREATE POLICY "Seller reads own tier history, Owner reads all" ON public.seller_tier_events FOR SELECT TO authenticated
  USING (seller_id = (SELECT auth.uid()) OR (SELECT public.has_role((SELECT auth.uid()), 'owner')));
CREATE POLICY "Owner and Admins read excluded orders" ON public.seller_tier_excluded_orders FOR SELECT TO authenticated
  USING ((SELECT public.has_role((SELECT auth.uid()), 'owner')) OR (SELECT public.has_role((SELECT auth.uid()), 'admin')));
CREATE POLICY "Seller reads own agreement, Owner reads all" ON public.seller_custom_rates FOR SELECT TO authenticated
  USING (seller_id = (SELECT auth.uid()) OR (SELECT public.has_role((SELECT auth.uid()), 'owner')));
CREATE POLICY "Seller reads own order fees, Owner reads all" ON public.seller_fee_allocations FOR SELECT TO authenticated
  USING (seller_id = (SELECT auth.uid()) OR (SELECT public.has_role((SELECT auth.uid()), 'owner')));

-- History is permanent: events and exclusions never change; an agreement can only be ended, never edited or removed.
CREATE FUNCTION public.seller_tier_history_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_TABLE_NAME = 'seller_custom_rates' AND TG_OP = 'UPDATE' THEN
    IF (to_jsonb(OLD)->>'revoked_at') IS NULL AND (to_jsonb(NEW)->>'revoked_at') IS NOT NULL
       AND (to_jsonb(NEW) - 'revoked_at' - 'revoked_by' - 'revoke_reason') = (to_jsonb(OLD) - 'revoked_at' - 'revoked_by' - 'revoke_reason') THEN
      RETURN NEW;
    END IF;
  END IF;
  RAISE EXCEPTION 'Seller tier history is permanent and cannot be changed or removed.';
END $$;
CREATE TRIGGER seller_tier_events_permanent BEFORE UPDATE OR DELETE ON public.seller_tier_events FOR EACH ROW EXECUTE FUNCTION public.seller_tier_history_guard();
CREATE TRIGGER seller_tier_events_no_truncate BEFORE TRUNCATE ON public.seller_tier_events FOR EACH STATEMENT EXECUTE FUNCTION public.seller_tier_history_guard();
CREATE TRIGGER seller_tier_excluded_orders_permanent BEFORE UPDATE OR DELETE ON public.seller_tier_excluded_orders FOR EACH ROW EXECUTE FUNCTION public.seller_tier_history_guard();
CREATE TRIGGER seller_tier_excluded_orders_no_truncate BEFORE TRUNCATE ON public.seller_tier_excluded_orders FOR EACH STATEMENT EXECUTE FUNCTION public.seller_tier_history_guard();
CREATE TRIGGER seller_custom_rates_permanent BEFORE UPDATE OR DELETE ON public.seller_custom_rates FOR EACH ROW EXECUTE FUNCTION public.seller_tier_history_guard();
CREATE TRIGGER seller_custom_rates_no_truncate BEFORE TRUNCATE ON public.seller_custom_rates FOR EACH STATEMENT EXECUTE FUNCTION public.seller_tier_history_guard();

-- A seller's qualifying balance at a moment: eligible merchandise delivered in the 720 hours up to and including it.
CREATE FUNCTION public.seller_rolling_eligible_cents(_seller_id uuid, _at timestamptz DEFAULT now()) RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(sum(GREATEST(0, round(o.amount * 100)::bigint - round(coalesce(o.shipping_amount, 0) * 100)::bigint - round(coalesce(o.refunded_amount, 0) * 100)::bigint)), 0)::bigint
  FROM public.orders o LEFT JOIN public.listings l ON l.id = o.listing_id
  WHERE o.seller_id = _seller_id AND o.payment_status = 'paid'
    AND o.delivered_at <= _at AND o.delivered_at > _at - interval '720 hours'
    AND (l.channel IS NULL OR l.channel = 'marketplace')
    AND NOT coalesce(o.company_retail, false) AND NOT coalesce(o.is_giveaway, false)
    AND o.refunded_at IS NULL AND coalesce(o.status, '') NOT IN ('cancelled','canceled','refunded')
    AND NOT EXISTS (SELECT 1 FROM public.seller_tier_excluded_orders x WHERE x.order_id = o.id)
    AND NOT EXISTS (SELECT 1 FROM public.disputes d WHERE d.order_id = o.id AND d.lifecycle_status IN ('opened','evidence_pending','under_review','escalated')) $$;

CREATE FUNCTION public.seller_tier_state_json(s public.seller_tier_status) RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path = public AS
$$ SELECT jsonb_build_object('tier', s.tier, 'rate_bps', s.rate_bps, 'earned_at', s.earned_at, 'protected_until', s.protected_until, 'evaluated_at', s.evaluated_at, 'rolling_cents', s.rolling_cents) $$;

-- Brings a seller's tier up to date at _at and returns it. It walks forward through every delivery and every end of
-- protection since the last check, in time order, so the result is the same however often or rarely it is called.
CREATE FUNCTION public.seller_tier_refresh(_seller_id uuid, _at timestamptz DEFAULT now()) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.seller_tier_status%ROWTYPE; v_point timestamptz; v_delivery timestamptz; v_cents bigint; v_steps int := 0;
        q_name text; q_rate int; q_rank int;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('seller_tier:' || _seller_id::text, 0));
  SELECT * INTO s FROM public.seller_tier_status st WHERE st.seller_id = _seller_id;
  IF NOT FOUND THEN
    v_cents := public.seller_rolling_eligible_cents(_seller_id, _at);
    SELECT t.tier_name, t.tier_rate_bps, t.tier_rank INTO q_name, q_rate, q_rank FROM public.seller_tier_for(v_cents) t;
    INSERT INTO public.seller_tier_status AS st (seller_id, tier, rate_bps, earned_at, protected_until, evaluated_at, rolling_cents)
    VALUES (_seller_id, q_name, q_rate, _at, CASE WHEN q_rank > 0 THEN _at + interval '720 hours' END, _at, v_cents) RETURNING * INTO s;
    INSERT INTO public.seller_tier_events (seller_id, at, kind, from_tier, to_tier, from_rate_bps, to_rate_bps, rolling_cents, protected_until)
    VALUES (_seller_id, _at, 'start', NULL, s.tier, NULL, s.rate_bps, v_cents, s.protected_until);
    RETURN public.seller_tier_state_json(s);
  END IF;
  IF _at <= s.evaluated_at THEN RETURN public.seller_tier_state_json(s); END IF;
  LOOP
    v_steps := v_steps + 1;
    IF v_steps > 20000 THEN v_point := _at;
    ELSE
      SELECT min(o.delivered_at) INTO v_delivery FROM public.orders o
      WHERE o.seller_id = _seller_id AND o.payment_status = 'paid' AND o.delivered_at > s.evaluated_at AND o.delivered_at <= _at;
      v_point := coalesce(LEAST(v_delivery, CASE WHEN s.protected_until <= _at THEN s.protected_until END), _at);
    END IF;
    v_cents := public.seller_rolling_eligible_cents(_seller_id, v_point);
    SELECT t.tier_name, t.tier_rate_bps, t.tier_rank INTO q_name, q_rate, q_rank FROM public.seller_tier_for(v_cents) t;
    IF q_rank > public.seller_tier_rank(s.tier) THEN
      -- A higher tier is unlocked the moment the balance reaches it, and starts a new 30 days of protection.
      INSERT INTO public.seller_tier_events (seller_id, at, kind, from_tier, to_tier, from_rate_bps, to_rate_bps, rolling_cents, protected_until)
      VALUES (_seller_id, v_point, 'upgrade', s.tier, q_name, s.rate_bps, q_rate, v_cents, v_point + interval '720 hours');
      s.tier := q_name; s.rate_bps := q_rate; s.earned_at := v_point; s.protected_until := v_point + interval '720 hours';
    ELSIF s.protected_until IS NOT NULL AND v_point >= s.protected_until THEN
      IF q_rank = public.seller_tier_rank(s.tier) THEN
        -- Still qualifying when protection ends: renewed for another 30 days.
        INSERT INTO public.seller_tier_events (seller_id, at, kind, from_tier, to_tier, from_rate_bps, to_rate_bps, rolling_cents, protected_until)
        VALUES (_seller_id, v_point, 'renewal', s.tier, s.tier, s.rate_bps, s.rate_bps, v_cents, v_point + interval '720 hours');
        s.protected_until := v_point + interval '720 hours';
      ELSE
        -- No longer qualifying when protection ends: moved to the tier the balance earns, for sales from now on.
        INSERT INTO public.seller_tier_events (seller_id, at, kind, from_tier, to_tier, from_rate_bps, to_rate_bps, rolling_cents, protected_until)
        VALUES (_seller_id, v_point, 'downgrade', s.tier, q_name, s.rate_bps, q_rate, v_cents, CASE WHEN q_rank > 0 THEN v_point + interval '720 hours' END);
        s.tier := q_name; s.rate_bps := q_rate; s.earned_at := v_point; s.protected_until := CASE WHEN q_rank > 0 THEN v_point + interval '720 hours' END;
      END IF;
    END IF;
    s.evaluated_at := GREATEST(s.evaluated_at, v_point); s.rolling_cents := v_cents;
    EXIT WHEN v_point >= _at;
  END LOOP;
  UPDATE public.seller_tier_status st SET tier = s.tier, rate_bps = s.rate_bps, earned_at = s.earned_at, protected_until = s.protected_until,
    evaluated_at = s.evaluated_at, rolling_cents = s.rolling_cents, updated_at = now() WHERE st.seller_id = _seller_id;
  RETURN public.seller_tier_state_json(s);
END $$;

-- The rate a seller is charged at a moment: the protected tier rate, or a current personal agreement when it is lower.
CREATE FUNCTION public.seller_selling_rate(_seller_id uuid, _at timestamptz DEFAULT now()) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_q jsonb := public.seller_tier_refresh(_seller_id, _at); v_c public.seller_custom_rates%ROWTYPE;
BEGIN
  SELECT * INTO v_c FROM public.seller_custom_rates c
  WHERE c.seller_id = _seller_id AND c.revoked_at IS NULL AND c.starts_at <= _at AND (c.ends_at IS NULL OR c.ends_at > _at)
  ORDER BY c.rate_bps ASC, c.created_at DESC LIMIT 1;
  IF FOUND AND v_c.rate_bps < (v_q->>'rate_bps')::int THEN
    RETURN v_q || jsonb_build_object('rate_bps', v_c.rate_bps, 'source', 'custom', 'tier_rate_bps', v_q->'rate_bps', 'agreement_id', v_c.id, 'agreement_ends_at', v_c.ends_at);
  END IF;
  RETURN v_q || jsonb_build_object('source', 'tier', 'tier_rate_bps', v_q->'rate_bps');
END $$;

-- Selling fee for one order. The first answer for an order is kept: a retry returns it, an unpaid order whose amount
-- changed is re-priced at the SAME rate, and a paid order is never re-priced. A later tier change never touches it.
CREATE FUNCTION public.allocate_seller_tier_commission(_order_id uuid, _seller_id uuid, _sale_cents bigint, _at timestamptz DEFAULT now()) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_a public.seller_fee_allocations%ROWTYPE; v_r jsonb; v_paid boolean; v_fee bigint;
BEGIN
  IF _sale_cents IS NULL OR _sale_cents < 0 THEN RAISE EXCEPTION 'sale must be non-negative'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('seller_tier_fee:' || _order_id::text, 0));
  SELECT * INTO v_a FROM public.seller_fee_allocations a WHERE a.order_id = _order_id;
  IF FOUND THEN
    IF v_a.seller_id <> _seller_id THEN RAISE EXCEPTION 'This order belongs to another seller.'; END IF;
    SELECT (o.payment_status = 'paid') INTO v_paid FROM public.orders o WHERE o.id = _order_id;
    IF v_a.sale_cents <> _sale_cents AND NOT coalesce(v_paid, false) THEN
      v_fee := round(_sale_cents * v_a.rate_bps / 10000.0)::bigint;
      UPDATE public.seller_fee_allocations a SET sale_cents = _sale_cents, fee_cents = v_fee, updated_at = now() WHERE a.order_id = _order_id RETURNING * INTO v_a;
    END IF;
  ELSE
    v_r := public.seller_selling_rate(_seller_id, _at);
    v_fee := round(_sale_cents * (v_r->>'rate_bps')::int / 10000.0)::bigint;
    INSERT INTO public.seller_fee_allocations AS a (order_id, seller_id, sale_cents, rate_bps, rate_source, tier, fee_cents, rated_at)
    VALUES (_order_id, _seller_id, _sale_cents, (v_r->>'rate_bps')::int, v_r->>'source', v_r->>'tier', v_fee, _at)
    RETURNING * INTO v_a;
  END IF;
  RETURN jsonb_build_object('commission_cents', v_a.fee_cents, 'rate_bps', v_a.rate_bps, 'source', v_a.rate_source, 'tier', v_a.tier, 'rated_at', v_a.rated_at);
END $$;

-- Scheduled upkeep: brings up to date every seller whose protection has ended or who has a delivery not yet counted,
-- so upgrades, renewals and changes are recorded on time even when the seller makes no new sale.
CREATE FUNCTION public.seller_tier_review_due(_at timestamptz DEFAULT now(), _limit int DEFAULT 500) RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r record; n int := 0;
BEGIN
  FOR r IN
    SELECT d.seller_id FROM (
      SELECT st.seller_id, st.evaluated_at FROM public.seller_tier_status st
      WHERE st.protected_until <= _at
         OR EXISTS (SELECT 1 FROM public.orders o WHERE o.seller_id = st.seller_id AND o.payment_status = 'paid' AND o.delivered_at > st.evaluated_at AND o.delivered_at <= _at)
      UNION
      SELECT o.seller_id, NULL::timestamptz FROM public.orders o
      WHERE o.payment_status = 'paid' AND o.delivered_at > _at - interval '720 hours' AND o.delivered_at <= _at
        AND NOT EXISTS (SELECT 1 FROM public.seller_tier_status st WHERE st.seller_id = o.seller_id)
    ) d ORDER BY d.evaluated_at NULLS FIRST, d.seller_id LIMIT GREATEST(1, LEAST(coalesce(_limit, 500), 5000))
  LOOP
    PERFORM public.seller_tier_refresh(r.seller_id, _at); n := n + 1;
  END LOOP;
  RETURN n;
END $$;

-- True the first time a notice of this kind is claimed for this seller and period; false on every repeat.
CREATE FUNCTION public.claim_seller_tier_notice(_seller_id uuid, _kind text, _ref text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_n int;
BEGIN
  INSERT INTO public.seller_tier_notices AS n (seller_id, kind, ref) VALUES (_seller_id, _kind, _ref)
  ON CONFLICT ON CONSTRAINT seller_tier_notices_pkey DO NOTHING;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n = 1;
END $$;

-- Fraud review (Owner or an Admin, never on their own account): removes orders from qualification for good and takes
-- away any protection they earned. The seller moves at once to the tier their remaining sales earn, for sales from
-- now on; fees already charged are not changed. The same request twice does it once.
CREATE FUNCTION public.staff_remove_seller_qualification(_seller_id uuid, _order_ids uuid[], _reason text, _request_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.seller_tier_status%ROWTYPE; v_now timestamptz := now(); v_cents bigint; q_name text; q_rate int; q_rank int;
BEGIN
  IF auth.uid() IS NULL OR NOT (public.has_role(auth.uid(), 'owner') OR public.has_role(auth.uid(), 'admin')) THEN RAISE EXCEPTION 'Only the Owner or an Admin can remove a seller''s qualification.'; END IF;
  IF _seller_id = auth.uid() THEN RAISE EXCEPTION 'Staff cannot review their own seller account.'; END IF;
  IF length(btrim(coalesce(_reason, ''))) < 10 THEN RAISE EXCEPTION 'Write the reason for this review (at least 10 characters).'; END IF;
  IF _request_id IS NULL OR coalesce(array_length(_order_ids, 1), 0) = 0 THEN RAISE EXCEPTION 'Choose at least one order.'; END IF;
  PERFORM public.seller_tier_refresh(_seller_id, v_now);
  PERFORM pg_advisory_xact_lock(hashtextextended('seller_tier:' || _seller_id::text, 0));
  SELECT * INTO s FROM public.seller_tier_status st WHERE st.seller_id = _seller_id;
  IF EXISTS (SELECT 1 FROM public.seller_tier_events e WHERE e.request_id = _request_id) THEN RETURN public.seller_tier_state_json(s); END IF;
  IF EXISTS (SELECT 1 FROM unnest(_order_ids) i WHERE NOT EXISTS (SELECT 1 FROM public.orders o WHERE o.id = i AND o.seller_id = _seller_id)) THEN RAISE EXCEPTION 'Every order must belong to this seller.'; END IF;
  INSERT INTO public.seller_tier_excluded_orders AS x (order_id, seller_id, reason, excluded_by)
  SELECT DISTINCT i, _seller_id, btrim(_reason), auth.uid() FROM unnest(_order_ids) i ON CONFLICT (order_id) DO NOTHING;
  v_cents := public.seller_rolling_eligible_cents(_seller_id, v_now);
  SELECT t.tier_name, t.tier_rate_bps, t.tier_rank INTO q_name, q_rate, q_rank FROM public.seller_tier_for(v_cents) t;
  INSERT INTO public.seller_tier_events (seller_id, at, kind, from_tier, to_tier, from_rate_bps, to_rate_bps, rolling_cents, protected_until, note, actor_id, request_id)
  VALUES (_seller_id, v_now, 'protection_removed', s.tier, CASE WHEN q_rank < public.seller_tier_rank(s.tier) THEN q_name ELSE s.tier END,
          s.rate_bps, CASE WHEN q_rank < public.seller_tier_rank(s.tier) THEN q_rate ELSE s.rate_bps END, v_cents,
          CASE WHEN q_rank < public.seller_tier_rank(s.tier) THEN CASE WHEN q_rank > 0 THEN v_now + interval '720 hours' END ELSE s.protected_until END, btrim(_reason), auth.uid(), _request_id);
  IF q_rank < public.seller_tier_rank(s.tier) THEN
    UPDATE public.seller_tier_status st SET tier = q_name, rate_bps = q_rate, earned_at = v_now, protected_until = CASE WHEN q_rank > 0 THEN v_now + interval '720 hours' END,
      evaluated_at = v_now, rolling_cents = v_cents, updated_at = now() WHERE st.seller_id = _seller_id RETURNING * INTO s;
  ELSE
    UPDATE public.seller_tier_status st SET rolling_cents = v_cents, updated_at = now() WHERE st.seller_id = _seller_id RETURNING * INTO s;
  END IF;
  RETURN public.seller_tier_state_json(s);
END $$;

-- Owner only: start or end a personal agreement. The same request twice does it once.
CREATE FUNCTION public.owner_set_seller_custom_rate(_seller_id uuid, _rate_bps int, _starts_at timestamptz, _ends_at timestamptz, _reason text, _request_id uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'owner') THEN RAISE EXCEPTION 'Only the Owner can set a personal selling rate.'; END IF;
  IF _seller_id = auth.uid() THEN RAISE EXCEPTION 'The Owner cannot set a personal rate on their own account.'; END IF;
  IF _rate_bps IS NULL OR _rate_bps < 0 OR _rate_bps > 800 THEN RAISE EXCEPTION 'The rate must be between 0%% and the Standard 8%%.'; END IF;
  IF length(btrim(coalesce(_reason, ''))) < 10 THEN RAISE EXCEPTION 'Write the reason for this agreement (at least 10 characters).'; END IF;
  SELECT c.id INTO v_id FROM public.seller_custom_rates c WHERE c.request_id = _request_id;
  IF FOUND THEN RETURN v_id; END IF;
  INSERT INTO public.seller_custom_rates AS c (seller_id, rate_bps, starts_at, ends_at, reason, request_id, created_by)
  VALUES (_seller_id, _rate_bps, coalesce(_starts_at, now()), _ends_at, btrim(_reason), _request_id, auth.uid()) RETURNING c.id INTO v_id;
  RETURN v_id;
END $$;

CREATE FUNCTION public.owner_end_seller_custom_rate(_agreement_id uuid, _reason text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'owner') THEN RAISE EXCEPTION 'Only the Owner can end a personal selling rate.'; END IF;
  IF length(btrim(coalesce(_reason, ''))) < 10 THEN RAISE EXCEPTION 'Write the reason for ending this agreement (at least 10 characters).'; END IF;
  UPDATE public.seller_custom_rates c SET revoked_at = now(), revoked_by = auth.uid(), revoke_reason = btrim(_reason) WHERE c.id = _agreement_id AND c.revoked_at IS NULL;
  RETURN FOUND;
END $$;

-- New-seller promotion: 5% for enrollments created from now on. Existing enrollments keep the rate they were given.
ALTER TABLE public.promotion_enrollments ALTER COLUMN rate_bps SET DEFAULT 500;

-- The promotional rate a seller could draw on at a moment, or NULL. Read-only; the app uses it to charge whichever of
-- the promotional rate and the seller's own rate is lower, without spending allowance that would not help the seller.
-- It looks at the enrollment's rate and dates only: the live promotion step enforces the $3,000 itself and returns the
-- fee it already gave an order, so a checkout retry on an order that holds the last of the allowance keeps its fee.
CREATE FUNCTION public.intro_promo_rate_bps(_seller_id uuid, _at timestamptz DEFAULT now()) RETURNS int
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT e.rate_bps FROM public.promotion_enrollments e
  WHERE e.program = 'intro_3pct' AND e.status = 'active' AND (e.user_id = _seller_id OR _seller_id = ANY (e.linked_user_ids))
    AND e.activated_at <= _at AND e.expires_at > _at
  ORDER BY e.activated_at LIMIT 1 $$;

REVOKE ALL ON FUNCTION public.seller_rolling_eligible_cents(uuid, timestamptz), public.seller_tier_refresh(uuid, timestamptz), public.seller_selling_rate(uuid, timestamptz),
  public.allocate_seller_tier_commission(uuid, uuid, bigint, timestamptz), public.seller_tier_review_due(timestamptz, int), public.claim_seller_tier_notice(uuid, text, text),
  public.staff_remove_seller_qualification(uuid, uuid[], text, uuid), public.owner_set_seller_custom_rate(uuid, int, timestamptz, timestamptz, text, uuid),
  public.owner_end_seller_custom_rate(uuid, text), public.intro_promo_rate_bps(uuid, timestamptz), public.seller_tier_history_guard(), public.seller_tier_state_json(public.seller_tier_status)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.seller_rolling_eligible_cents(uuid, timestamptz), public.seller_tier_refresh(uuid, timestamptz), public.seller_selling_rate(uuid, timestamptz),
  public.allocate_seller_tier_commission(uuid, uuid, bigint, timestamptz), public.seller_tier_review_due(timestamptz, int), public.claim_seller_tier_notice(uuid, text, text),
  public.intro_promo_rate_bps(uuid, timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.staff_remove_seller_qualification(uuid, uuid[], text, uuid), public.owner_set_seller_custom_rate(uuid, int, timestamptz, timestamptz, text, uuid),
  public.owner_end_seller_custom_rate(uuid, text) TO authenticated;
