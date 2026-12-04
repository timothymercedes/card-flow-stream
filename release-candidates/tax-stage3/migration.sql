-- =============================================================================
-- UNAPPLIED REVIEW CANDIDATE — Tax Stage 3 storage (Dec 4 2026). Additive only:
-- three new tables and three server-only routines. Apply to the shared database
-- ONLY after separate, explicit owner approval. Not in any migrations folder.
--
-- 1. order_tax_calculations + order_tax_lines: the per-order, per-jurisdiction
--    breakdown of the sales tax that was charged, exactly as the rate provider
--    returned it for the order's ship-to address. Written once, by the server
--    only, through record_order_tax_breakdown; the lines must add up to the total;
--    records are permanent (no update, no delete).
-- 2. seller_tax_identities: what a seller certified on a W-9-style form. The full
--    tax ID number is NEVER stored here (only its type and last 4 digits, plus the
--    reference of the provider record that holds it).
--
-- NOT touched: orders, platform_revenue, payouts, balances, any existing row,
-- policy, grant or routine. Nothing in checkout reads or writes these tables until
-- a separately approved app release.
-- =============================================================================
BEGIN;

DO $preflight$
BEGIN
  IF to_regclass('public.orders') IS NULL OR to_regprocedure('public.has_role(uuid, public.app_role)') IS NULL THEN
    RAISE EXCEPTION 'preflight: orders / has_role not found';
  END IF;
  IF to_regclass('public.order_tax_calculations') IS NOT NULL OR to_regclass('public.seller_tax_identities') IS NOT NULL THEN
    RAISE EXCEPTION 'preflight: tax stage 3 storage already applied';
  END IF;
END
$preflight$;

-- ---------- per-order tax breakdown ----------
CREATE TABLE public.order_tax_calculations (
  order_id uuid NOT NULL,
  environment text NOT NULL CHECK (environment IN ('sandbox','live')),
  provider text NOT NULL CHECK (provider IN ('stripe_tax')),
  provider_calculation_id text NOT NULL CHECK (length(provider_calculation_id) BETWEEN 3 AND 200),
  dest_country text NOT NULL CHECK (dest_country ~ '^[A-Z]{2}$'),
  dest_state text NOT NULL CHECK (dest_state ~ '^[A-Z]{2}$'),
  dest_postal_code text NOT NULL CHECK (length(dest_postal_code) BETWEEN 3 AND 12),
  merchandise_cents bigint NOT NULL CHECK (merchandise_cents >= 0),
  shipping_cents bigint NOT NULL CHECK (shipping_cents >= 0),
  total_tax_cents bigint NOT NULL CHECK (total_tax_cents >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (order_id, environment),
  UNIQUE (provider, provider_calculation_id, order_id)
);
CREATE TABLE public.order_tax_lines (
  order_id uuid NOT NULL,
  environment text NOT NULL,
  line_no smallint NOT NULL CHECK (line_no BETWEEN 1 AND 40),
  applies_to text NOT NULL CHECK (applies_to IN ('merchandise','shipping')),
  jurisdiction_level text NOT NULL CHECK (jurisdiction_level IN ('country','state','county','city','district')),
  jurisdiction_name text NOT NULL CHECK (length(jurisdiction_name) BETWEEN 1 AND 120),
  -- rate in millionths (8.875% = 88750) so no fraction of a percent is lost
  rate_ppm integer NOT NULL CHECK (rate_ppm BETWEEN 0 AND 250000),
  taxable_cents bigint NOT NULL CHECK (taxable_cents >= 0),
  tax_cents bigint NOT NULL CHECK (tax_cents >= 0),
  PRIMARY KEY (order_id, environment, line_no),
  FOREIGN KEY (order_id, environment) REFERENCES public.order_tax_calculations(order_id, environment) ON DELETE RESTRICT
);

REVOKE ALL ON public.order_tax_calculations, public.order_tax_lines FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.order_tax_calculations, public.order_tax_lines TO authenticated, service_role;
ALTER TABLE public.order_tax_calculations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_tax_lines ENABLE ROW LEVEL SECURITY;
-- Tax held for authorities is owner finance: only the owner and admins read the breakdown.
CREATE POLICY "Owner and admins read order tax calculations" ON public.order_tax_calculations FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'owner') OR public.has_role(auth.uid(), 'admin'));
CREATE POLICY "Owner and admins read order tax lines" ON public.order_tax_lines FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'owner') OR public.has_role(auth.uid(), 'admin'));

CREATE FUNCTION public.order_tax_records_are_permanent() RETURNS trigger
 LANGUAGE plpgsql SET search_path TO 'public' AS $function$
BEGIN
  RAISE EXCEPTION 'order tax records are permanent and cannot be changed or removed' USING ERRCODE = '42501';
END;
$function$;
CREATE TRIGGER order_tax_calculations_permanent BEFORE UPDATE OR DELETE ON public.order_tax_calculations
  FOR EACH ROW EXECUTE FUNCTION public.order_tax_records_are_permanent();
CREATE TRIGGER order_tax_lines_permanent BEFORE UPDATE OR DELETE ON public.order_tax_lines
  FOR EACH ROW EXECUTE FUNCTION public.order_tax_records_are_permanent();
CREATE TRIGGER order_tax_calculations_no_truncate BEFORE TRUNCATE ON public.order_tax_calculations
  FOR EACH STATEMENT EXECUTE FUNCTION public.order_tax_records_are_permanent();
CREATE TRIGGER order_tax_lines_no_truncate BEFORE TRUNCATE ON public.order_tax_lines
  FOR EACH STATEMENT EXECUTE FUNCTION public.order_tax_records_are_permanent();

-- The only writer. Same order + same calculation again = no change (safe retry);
-- a different calculation for an order that already has one is refused.
CREATE FUNCTION public.record_order_tax_breakdown(
  _order_id uuid, _environment text, _provider_calculation_id text,
  _dest_country text, _dest_state text, _dest_postal_code text,
  _merchandise_cents bigint, _shipping_cents bigint, _total_tax_cents bigint, _lines jsonb
) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  _existing public.order_tax_calculations;
  _sum bigint; _n int;
BEGIN
  IF _order_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.orders WHERE id = _order_id) THEN
    RAISE EXCEPTION 'order not found' USING ERRCODE = '23503';
  END IF;
  IF jsonb_typeof(_lines) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'lines must be a list' USING ERRCODE = '22023'; END IF;
  _n := jsonb_array_length(_lines);
  IF _n > 40 THEN RAISE EXCEPTION 'too many tax lines' USING ERRCODE = '22023'; END IF;
  SELECT COALESCE(sum((l->>'tax_cents')::bigint), 0) INTO _sum FROM jsonb_array_elements(_lines) l;
  IF _sum <> _total_tax_cents THEN
    RAISE EXCEPTION 'tax lines (%) do not add up to the total (%)', _sum, _total_tax_cents USING ERRCODE = '23514';
  END IF;
  IF _total_tax_cents > 0 AND _n = 0 THEN RAISE EXCEPTION 'tax without a jurisdiction line' USING ERRCODE = '23514'; END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('order_tax:' || _order_id::text || ':' || _environment, 0));
  SELECT * INTO _existing FROM public.order_tax_calculations WHERE order_id = _order_id AND environment = _environment;
  IF FOUND THEN
    IF _existing.provider_calculation_id = _provider_calculation_id AND _existing.total_tax_cents = _total_tax_cents THEN
      RETURN jsonb_build_object('ok', true, 'recorded', false, 'reason', 'already_recorded');
    END IF;
    RAISE EXCEPTION 'this order already has a different tax calculation on record' USING ERRCODE = '23505';
  END IF;

  INSERT INTO public.order_tax_calculations (order_id, environment, provider, provider_calculation_id, dest_country, dest_state,
                                             dest_postal_code, merchandise_cents, shipping_cents, total_tax_cents)
  VALUES (_order_id, _environment, 'stripe_tax', _provider_calculation_id, upper(_dest_country), upper(_dest_state),
          _dest_postal_code, _merchandise_cents, _shipping_cents, _total_tax_cents);
  INSERT INTO public.order_tax_lines (order_id, environment, line_no, applies_to, jurisdiction_level, jurisdiction_name, rate_ppm, taxable_cents, tax_cents)
  SELECT _order_id, _environment, ord::smallint, l->>'applies_to', l->>'jurisdiction_level', l->>'jurisdiction_name',
         (l->>'rate_ppm')::integer, (l->>'taxable_cents')::bigint, (l->>'tax_cents')::bigint
    FROM jsonb_array_elements(_lines) WITH ORDINALITY AS t(l, ord);
  RETURN jsonb_build_object('ok', true, 'recorded', true, 'lines', _n);
END;
$function$;
REVOKE ALL ON FUNCTION public.record_order_tax_breakdown(uuid, text, text, text, text, text, bigint, bigint, bigint, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_order_tax_breakdown(uuid, text, text, text, text, text, bigint, bigint, bigint, jsonb) TO service_role;

-- ---------- seller tax identity (W-9 certification) ----------
CREATE TABLE public.seller_tax_identities (
  seller_id uuid PRIMARY KEY,
  legal_name text NOT NULL CHECK (length(btrim(legal_name)) BETWEEN 2 AND 200),
  business_name text CHECK (business_name IS NULL OR length(business_name) <= 200),
  tax_classification text NOT NULL CHECK (tax_classification IN
    ('individual','sole_proprietor','single_member_llc','c_corporation','s_corporation','partnership','trust_estate','llc_c','llc_s','llc_p','other')),
  tin_type text NOT NULL CHECK (tin_type IN ('ssn','ein','itin')),
  -- last four digits only; the full number lives with the payment provider, never here
  tin_last4 text NOT NULL CHECK (tin_last4 ~ '^[0-9]{4}$'),
  provider text NOT NULL CHECK (provider IN ('stripe_connect')),
  provider_ref text NOT NULL CHECK (length(provider_ref) BETWEEN 3 AND 200),
  address_state text NOT NULL CHECK (address_state ~ '^[A-Z]{2}$'),
  address_postal_code text NOT NULL CHECK (address_postal_code ~ '^[0-9]{5}(-[0-9]{4})?$'),
  status text NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted','verified','mismatch')),
  certified_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1)
);
CREATE TABLE public.seller_tax_identity_history (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  seller_id uuid NOT NULL,
  version integer NOT NULL,
  tax_classification text NOT NULL,
  tin_type text NOT NULL,
  tin_last4 text NOT NULL,
  status text NOT NULL,
  certified_at timestamptz NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (seller_id, version, status)
);
REVOKE ALL ON public.seller_tax_identities, public.seller_tax_identity_history FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.seller_tax_identities TO authenticated, service_role;
GRANT SELECT ON public.seller_tax_identity_history TO authenticated, service_role;
ALTER TABLE public.seller_tax_identities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seller_tax_identity_history ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Seller reads own tax identity" ON public.seller_tax_identities FOR SELECT TO authenticated USING (seller_id = auth.uid());
CREATE POLICY "Owner reads tax identities" ON public.seller_tax_identities FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'owner'));
CREATE POLICY "Owner reads tax identity history" ON public.seller_tax_identity_history FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'owner'));
CREATE TRIGGER seller_tax_identity_history_permanent BEFORE UPDATE OR DELETE ON public.seller_tax_identity_history
  FOR EACH ROW EXECUTE FUNCTION public.order_tax_records_are_permanent();

-- Server-only: called after the payment provider has accepted the seller's tax ID.
CREATE FUNCTION public.submit_seller_tax_identity(
  _seller_id uuid, _legal_name text, _business_name text, _tax_classification text, _tin_type text, _tin_last4 text,
  _provider_ref text, _address_state text, _address_postal_code text, _certified_at timestamptz
) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE _v integer;
BEGIN
  IF _seller_id IS NULL THEN RAISE EXCEPTION 'seller required' USING ERRCODE = '22023'; END IF;
  IF _certified_at IS NULL OR _certified_at > now() + interval '5 minutes' THEN
    RAISE EXCEPTION 'certification time is missing or in the future' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.seller_tax_identities (seller_id, legal_name, business_name, tax_classification, tin_type, tin_last4, provider,
                                            provider_ref, address_state, address_postal_code, status, certified_at)
  VALUES (_seller_id, btrim(_legal_name), nullif(btrim(coalesce(_business_name, '')), ''), _tax_classification, _tin_type, _tin_last4,
          'stripe_connect', _provider_ref, upper(_address_state), _address_postal_code, 'submitted', _certified_at)
  ON CONFLICT (seller_id) DO UPDATE
    SET legal_name = EXCLUDED.legal_name, business_name = EXCLUDED.business_name, tax_classification = EXCLUDED.tax_classification,
        tin_type = EXCLUDED.tin_type, tin_last4 = EXCLUDED.tin_last4, provider_ref = EXCLUDED.provider_ref,
        address_state = EXCLUDED.address_state, address_postal_code = EXCLUDED.address_postal_code,
        status = 'submitted', certified_at = EXCLUDED.certified_at, updated_at = now(),
        version = public.seller_tax_identities.version + 1
  RETURNING version INTO _v;
  INSERT INTO public.seller_tax_identity_history (seller_id, version, tax_classification, tin_type, tin_last4, status, certified_at)
  VALUES (_seller_id, _v, _tax_classification, _tin_type, _tin_last4, 'submitted', _certified_at);
  RETURN jsonb_build_object('ok', true, 'version', _v);
END;
$function$;
REVOKE ALL ON FUNCTION public.submit_seller_tax_identity(uuid, text, text, text, text, text, text, text, text, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_seller_tax_identity(uuid, text, text, text, text, text, text, text, text, timestamptz) TO service_role;

-- Server-only: the provider's answer on whether the name and number match IRS records.
CREATE FUNCTION public.set_seller_tax_identity_status(_seller_id uuid, _status text) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE r public.seller_tax_identities;
BEGIN
  IF _status NOT IN ('verified','mismatch') THEN RAISE EXCEPTION 'status must be verified or mismatch' USING ERRCODE = '22023'; END IF;
  UPDATE public.seller_tax_identities SET status = _status, updated_at = now() WHERE seller_id = _seller_id RETURNING * INTO r;
  IF NOT FOUND THEN RAISE EXCEPTION 'no tax identity on file for this seller' USING ERRCODE = '23503'; END IF;
  INSERT INTO public.seller_tax_identity_history (seller_id, version, tax_classification, tin_type, tin_last4, status, certified_at)
  VALUES (r.seller_id, r.version, r.tax_classification, r.tin_type, r.tin_last4, _status, r.certified_at)
  ON CONFLICT (seller_id, version, status) DO NOTHING;
  RETURN jsonb_build_object('ok', true, 'status', _status);
END;
$function$;
REVOKE ALL ON FUNCTION public.set_seller_tax_identity_status(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_seller_tax_identity_status(uuid, text) TO service_role;

COMMIT;
