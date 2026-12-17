-- Seller monthly selling fee tiers (Owner directive, Dec 17 2026). PREPARED, NOT ACTIVE.
-- Adds new tables and new functions only. It replaces no live function and changes no existing row: the weekly
-- allocator, its history and every commission already charged stay exactly as they are. Nothing here is called by the
-- app until the Owner approves activation (src/lib/sellerTiers.ts SELLER_TIERS_ACTIVE).
--
-- Rule: a seller's eligible delivered merchandise sales in one Eastern-Time calendar month set the selling fee for the
-- whole following month. Standard 8% from $0, Bronze 7% from $10,000, Silver 6% from $20,000, Gold 5% from $35,000,
-- Platinum 4% from $50,000, Diamond 3% from $75,000. Marketplace and Live count together, every category alike.
-- Shipping, tax, cancelled, refunded, disputed, giveaway and company retail orders do not count.

CREATE FUNCTION public.seller_fee_month_start(_at timestamptz) RETURNS timestamptz
LANGUAGE sql STABLE SET search_path = public AS
$$ SELECT date_trunc('month', _at AT TIME ZONE 'America/New_York') AT TIME ZONE 'America/New_York' $$;

CREATE FUNCTION public.seller_tier_for(_eligible_cents bigint, OUT tier_name text, OUT tier_rate_bps int)
LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT t.n, t.r FROM (VALUES ('standard',0::bigint,800),('bronze',1000000,700),('silver',2000000,600),
                               ('gold',3500000,500),('platinum',5000000,400),('diamond',7500000,300)) AS t(n, m, r)
  WHERE t.m <= GREATEST(coalesce(_eligible_cents, 0), 0) ORDER BY t.m DESC LIMIT 1 $$;

-- One line per seller per month: the rate that month, and the previous month's sales that earned it. Permanent.
CREATE TABLE public.seller_tier_qualifications (
  seller_id uuid NOT NULL,
  month_start timestamptz NOT NULL,
  basis_month_start timestamptz NOT NULL,
  eligible_cents bigint NOT NULL CHECK (eligible_cents >= 0),
  tier text NOT NULL CHECK (tier IN ('standard','bronze','silver','gold','platinum','diamond')),
  rate_bps int NOT NULL CHECK (rate_bps BETWEEN 300 AND 800),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT seller_tier_qualifications_pkey PRIMARY KEY (seller_id, month_start)
);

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

-- The fee applied to each order under the monthly rule, kept for good so a past sale always shows the rate it was charged.
CREATE TABLE public.seller_monthly_fee_allocations (
  order_id uuid NOT NULL,
  seller_id uuid NOT NULL,
  month_start timestamptz NOT NULL,
  sale_cents bigint NOT NULL CHECK (sale_cents >= 0),
  rate_bps int NOT NULL CHECK (rate_bps BETWEEN 0 AND 800),
  rate_source text NOT NULL CHECK (rate_source IN ('tier','custom')),
  tier text NOT NULL,
  fee_cents bigint NOT NULL CHECK (fee_cents >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT seller_monthly_fee_allocations_pkey PRIMARY KEY (order_id)
);
CREATE INDEX seller_monthly_fee_allocations_seller ON public.seller_monthly_fee_allocations (seller_id, month_start);

ALTER TABLE public.seller_tier_qualifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seller_custom_rates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seller_monthly_fee_allocations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.seller_tier_qualifications, public.seller_custom_rates, public.seller_monthly_fee_allocations FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.seller_tier_qualifications, public.seller_custom_rates, public.seller_monthly_fee_allocations TO authenticated;
GRANT ALL ON public.seller_tier_qualifications, public.seller_custom_rates, public.seller_monthly_fee_allocations TO service_role;
CREATE POLICY "Seller reads own tier history, Owner reads all" ON public.seller_tier_qualifications FOR SELECT TO authenticated
  USING (seller_id = auth.uid() OR public.has_role(auth.uid(), 'owner'));
CREATE POLICY "Seller reads own agreement, Owner reads all" ON public.seller_custom_rates FOR SELECT TO authenticated
  USING (seller_id = auth.uid() OR public.has_role(auth.uid(), 'owner'));
CREATE POLICY "Seller reads own order fees, Owner reads all" ON public.seller_monthly_fee_allocations FOR SELECT TO authenticated
  USING (seller_id = auth.uid() OR public.has_role(auth.uid(), 'owner'));

-- History is permanent: a qualification never changes; an agreement can only be ended, never edited or removed.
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
CREATE TRIGGER seller_tier_qualifications_permanent BEFORE UPDATE OR DELETE ON public.seller_tier_qualifications FOR EACH ROW EXECUTE FUNCTION public.seller_tier_history_guard();
CREATE TRIGGER seller_tier_qualifications_no_truncate BEFORE TRUNCATE ON public.seller_tier_qualifications FOR EACH STATEMENT EXECUTE FUNCTION public.seller_tier_history_guard();
CREATE TRIGGER seller_custom_rates_permanent BEFORE UPDATE OR DELETE ON public.seller_custom_rates FOR EACH ROW EXECUTE FUNCTION public.seller_tier_history_guard();
CREATE TRIGGER seller_custom_rates_no_truncate BEFORE TRUNCATE ON public.seller_custom_rates FOR EACH STATEMENT EXECUTE FUNCTION public.seller_tier_history_guard();

-- Eligible delivered merchandise sales of one seller in one Eastern month.
CREATE FUNCTION public.seller_month_eligible_cents(_seller_id uuid, _month_start timestamptz) RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(sum(GREATEST(0, round(o.amount * 100)::bigint - round(coalesce(o.shipping_amount, 0) * 100)::bigint - round(coalesce(o.refunded_amount, 0) * 100)::bigint)), 0)::bigint
  FROM public.orders o LEFT JOIN public.listings l ON l.id = o.listing_id
  WHERE o.seller_id = _seller_id AND o.payment_status = 'paid'
    AND o.delivered_at >= _month_start AND o.delivered_at < public.seller_fee_month_start(_month_start + interval '35 days')
    AND (l.channel IS NULL OR l.channel = 'marketplace')
    AND NOT coalesce(o.company_retail, false) AND NOT coalesce(o.is_giveaway, false)
    AND o.refunded_at IS NULL AND coalesce(o.status, '') NOT IN ('cancelled','canceled','refunded')
    AND NOT EXISTS (SELECT 1 FROM public.disputes d WHERE d.order_id = o.id AND d.lifecycle_status IN ('opened','evidence_pending','under_review','escalated')) $$;

-- Sets (once) the seller's tier for the month containing _at from the previous month's sales. Safe to call again.
CREATE FUNCTION public.qualify_seller_month(_seller_id uuid, _at timestamptz DEFAULT now()) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_month timestamptz := public.seller_fee_month_start(_at);
        v_basis timestamptz := public.seller_fee_month_start(v_month - interval '1 day');
        v_cents bigint; v_row public.seller_tier_qualifications%ROWTYPE;
BEGIN
  SELECT * INTO v_row FROM public.seller_tier_qualifications q WHERE q.seller_id = _seller_id AND q.month_start = v_month;
  IF NOT FOUND THEN
    v_cents := public.seller_month_eligible_cents(_seller_id, v_basis);
    INSERT INTO public.seller_tier_qualifications AS q (seller_id, month_start, basis_month_start, eligible_cents, tier, rate_bps)
    SELECT _seller_id, v_month, v_basis, v_cents, t.tier_name, t.tier_rate_bps FROM public.seller_tier_for(v_cents) t
    ON CONFLICT ON CONSTRAINT seller_tier_qualifications_pkey DO NOTHING;
    SELECT * INTO v_row FROM public.seller_tier_qualifications q WHERE q.seller_id = _seller_id AND q.month_start = v_month;
  END IF;
  RETURN jsonb_build_object('month_start', v_row.month_start, 'basis_month_start', v_row.basis_month_start,
    'eligible_cents', v_row.eligible_cents, 'tier', v_row.tier, 'rate_bps', v_row.rate_bps);
END $$;

-- The rate a seller is charged at a moment: a current personal agreement, otherwise the month's tier.
CREATE FUNCTION public.seller_selling_rate(_seller_id uuid, _at timestamptz DEFAULT now()) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_q jsonb := public.qualify_seller_month(_seller_id, _at); v_c public.seller_custom_rates%ROWTYPE;
BEGIN
  SELECT * INTO v_c FROM public.seller_custom_rates c
  WHERE c.seller_id = _seller_id AND c.revoked_at IS NULL AND c.starts_at <= _at AND (c.ends_at IS NULL OR c.ends_at > _at)
  ORDER BY c.starts_at DESC, c.created_at DESC LIMIT 1;
  IF FOUND THEN RETURN v_q || jsonb_build_object('rate_bps', v_c.rate_bps, 'source', 'custom', 'tier_rate_bps', v_q->'rate_bps', 'agreement_id', v_c.id, 'agreement_ends_at', v_c.ends_at); END IF;
  RETURN v_q || jsonb_build_object('source', 'tier', 'tier_rate_bps', v_q->'rate_bps');
END $$;

-- Selling fee for one order. The first answer for an order is kept: a retry returns it, an unpaid order whose amount
-- changed is re-priced at the SAME rate, and a paid order is never re-priced.
CREATE FUNCTION public.allocate_seller_monthly_commission(_order_id uuid, _seller_id uuid, _sale_cents bigint, _at timestamptz DEFAULT now()) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_a public.seller_monthly_fee_allocations%ROWTYPE; v_r jsonb; v_paid boolean; v_fee bigint;
BEGIN
  IF _sale_cents IS NULL OR _sale_cents < 0 THEN RAISE EXCEPTION 'sale must be non-negative'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('seller_monthly_fee:' || _order_id::text, 0));
  SELECT * INTO v_a FROM public.seller_monthly_fee_allocations a WHERE a.order_id = _order_id;
  IF FOUND THEN
    IF v_a.seller_id <> _seller_id THEN RAISE EXCEPTION 'This order belongs to another seller.'; END IF;
    SELECT (o.payment_status = 'paid') INTO v_paid FROM public.orders o WHERE o.id = _order_id;
    IF v_a.sale_cents <> _sale_cents AND NOT coalesce(v_paid, false) THEN
      v_fee := round(_sale_cents * v_a.rate_bps / 10000.0)::bigint;
      UPDATE public.seller_monthly_fee_allocations a SET sale_cents = _sale_cents, fee_cents = v_fee, updated_at = now() WHERE a.order_id = _order_id RETURNING * INTO v_a;
    END IF;
  ELSE
    v_r := public.seller_selling_rate(_seller_id, _at);
    v_fee := round(_sale_cents * (v_r->>'rate_bps')::int / 10000.0)::bigint;
    INSERT INTO public.seller_monthly_fee_allocations AS a (order_id, seller_id, month_start, sale_cents, rate_bps, rate_source, tier, fee_cents)
    VALUES (_order_id, _seller_id, (v_r->>'month_start')::timestamptz, _sale_cents, (v_r->>'rate_bps')::int, v_r->>'source', v_r->>'tier', v_fee)
    RETURNING * INTO v_a;
  END IF;
  RETURN jsonb_build_object('commission_cents', v_a.fee_cents, 'rate_bps', v_a.rate_bps, 'source', v_a.rate_source, 'tier', v_a.tier, 'month_start', v_a.month_start);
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

REVOKE ALL ON FUNCTION public.seller_month_eligible_cents(uuid, timestamptz), public.qualify_seller_month(uuid, timestamptz), public.seller_selling_rate(uuid, timestamptz),
  public.allocate_seller_monthly_commission(uuid, uuid, bigint, timestamptz), public.owner_set_seller_custom_rate(uuid, int, timestamptz, timestamptz, text, uuid),
  public.owner_end_seller_custom_rate(uuid, text), public.seller_tier_history_guard() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.seller_month_eligible_cents(uuid, timestamptz), public.qualify_seller_month(uuid, timestamptz), public.seller_selling_rate(uuid, timestamptz),
  public.allocate_seller_monthly_commission(uuid, uuid, bigint, timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.owner_set_seller_custom_rate(uuid, int, timestamptz, timestamptz, text, uuid), public.owner_end_seller_custom_rate(uuid, text) TO authenticated;
