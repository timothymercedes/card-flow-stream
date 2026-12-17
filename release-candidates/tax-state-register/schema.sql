-- State-by-state sales tax register (Owner requirement, Dec 17 2026). PREPARED, NOT APPLIED.
-- Adds three tables and three functions. Changes no existing table, row, policy or function.
BEGIN;

CREATE TABLE public.tax_state_register (
  code text PRIMARY KEY CHECK (code ~ '^[A-Z]{2}$'),
  name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('state','district','territory')),
  -- registered: collect what Stripe Tax calculates. registration_required: legally required, not done -> block.
  -- no_obligation: no current duty to collect -> sell without tax, reason recorded. no_sales_tax: no sales tax there.
  -- unknown: not reviewed yet -> block.
  status text NOT NULL DEFAULT 'unknown' CHECK (status IN ('registered','registration_required','no_obligation','no_sales_tax','unknown')),
  reason text,
  registered_on date,
  stripe_registration_id text,
  nexus_sales_cents bigint CHECK (nexus_sales_cents > 0),
  nexus_transactions integer CHECK (nexus_transactions > 0),
  warn_at_pct integer NOT NULL DEFAULT 80 CHECK (warn_at_pct BETWEEN 1 AND 100),
  filing_frequency text CHECK (filing_frequency IN ('monthly','quarterly','annual')),
  next_filing_due date,
  remitted_cents bigint NOT NULL DEFAULT 0 CHECK (remitted_cents >= 0),
  reviewed_by uuid,
  reviewed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT tax_state_register_reason CHECK (status IN ('registered','unknown') OR length(btrim(coalesce(reason,''))) >= 10),
  CONSTRAINT tax_state_register_registered CHECK (status <> 'registered' OR registered_on IS NOT NULL)
);

CREATE TABLE public.tax_state_register_history (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code text NOT NULL REFERENCES public.tax_state_register(code),
  changed_by uuid NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT now(),
  before jsonb NOT NULL,
  after jsonb NOT NULL
);

-- One line per payment decision that was not a plain "collect": a sale allowed without tax (with its reason) or a block.
CREATE TABLE public.tax_checkout_decisions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  decided_at timestamptz NOT NULL DEFAULT now(),
  code text,
  action text NOT NULL CHECK (action IN ('allow_no_tax','block')),
  reason text NOT NULL,
  order_ref text,
  environment text NOT NULL CHECK (environment IN ('sandbox','live'))
);
CREATE INDEX tax_checkout_decisions_recent ON public.tax_checkout_decisions (decided_at DESC);

ALTER TABLE public.tax_state_register ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tax_state_register_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tax_checkout_decisions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tax_state_register, public.tax_state_register_history, public.tax_checkout_decisions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.tax_state_register, public.tax_state_register_history, public.tax_checkout_decisions TO authenticated;
GRANT ALL ON public.tax_state_register, public.tax_state_register_history, public.tax_checkout_decisions TO service_role;
-- Owner only. Administrators and staff cannot read it; nobody writes directly.
CREATE POLICY tax_state_register_owner_read ON public.tax_state_register FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'owner'::public.app_role));
CREATE POLICY tax_state_register_history_owner_read ON public.tax_state_register_history FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'owner'::public.app_role));
CREATE POLICY tax_checkout_decisions_owner_read ON public.tax_checkout_decisions FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'owner'::public.app_role));

CREATE FUNCTION public.tax_state_register_history_locked() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Tax register history cannot be changed or removed'; END $$;
CREATE TRIGGER tax_state_register_history_locked BEFORE UPDATE OR DELETE ON public.tax_state_register_history
  FOR EACH ROW EXECUTE FUNCTION public.tax_state_register_history_locked();

-- The Owner changes one jurisdiction; every change is kept in the history.
CREATE FUNCTION public.owner_tax_register_set(_code text, _patch jsonb) RETURNS public.tax_state_register
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE old public.tax_state_register; new public.tax_state_register; bad text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'owner'::public.app_role) THEN RAISE EXCEPTION 'Only the Owner can change the tax register'; END IF;
  SELECT k INTO bad FROM jsonb_object_keys(coalesce(_patch, '{}'::jsonb)) k
    WHERE k NOT IN ('status','reason','registered_on','stripe_registration_id','nexus_sales_cents','nexus_transactions','warn_at_pct','filing_frequency','next_filing_due','remitted_cents') LIMIT 1;
  IF bad IS NOT NULL THEN RAISE EXCEPTION 'Unknown field: %', bad; END IF;
  SELECT * INTO old FROM public.tax_state_register WHERE code = upper(btrim(_code)) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Unknown jurisdiction'; END IF;
  UPDATE public.tax_state_register r SET
    status = coalesce(_patch->>'status', r.status),
    reason = CASE WHEN _patch ? 'reason' THEN nullif(btrim(_patch->>'reason'), '') ELSE r.reason END,
    registered_on = CASE WHEN _patch ? 'registered_on' THEN (_patch->>'registered_on')::date ELSE r.registered_on END,
    stripe_registration_id = CASE WHEN _patch ? 'stripe_registration_id' THEN nullif(btrim(_patch->>'stripe_registration_id'), '') ELSE r.stripe_registration_id END,
    nexus_sales_cents = CASE WHEN _patch ? 'nexus_sales_cents' THEN (_patch->>'nexus_sales_cents')::bigint ELSE r.nexus_sales_cents END,
    nexus_transactions = CASE WHEN _patch ? 'nexus_transactions' THEN (_patch->>'nexus_transactions')::integer ELSE r.nexus_transactions END,
    warn_at_pct = coalesce((_patch->>'warn_at_pct')::integer, r.warn_at_pct),
    filing_frequency = CASE WHEN _patch ? 'filing_frequency' THEN _patch->>'filing_frequency' ELSE r.filing_frequency END,
    next_filing_due = CASE WHEN _patch ? 'next_filing_due' THEN (_patch->>'next_filing_due')::date ELSE r.next_filing_due END,
    remitted_cents = coalesce((_patch->>'remitted_cents')::bigint, r.remitted_cents),
    reviewed_by = auth.uid(), reviewed_at = now(), updated_at = now()
  WHERE r.code = old.code RETURNING * INTO new;
  INSERT INTO public.tax_state_register_history(code, changed_by, before, after) VALUES (old.code, auth.uid(), to_jsonb(old), to_jsonb(new));
  RETURN new;
END $$;
REVOKE ALL ON FUNCTION public.owner_tax_register_set(text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owner_tax_register_set(text, jsonb) TO authenticated;

-- The payment rule. The server passes Stripe Tax's own answer; this decides collect / sell without tax / block.
-- An unregistered place is never treated as tax-free on its own: only a recorded Owner decision allows a sale without tax.
CREATE FUNCTION public.tax_checkout_decision(_code text, _provider_collecting boolean, _tax_cents integer, _order_ref text, _environment text, _record boolean DEFAULT true)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.tax_state_register; act text; why text;
BEGIN
  SELECT * INTO r FROM public.tax_state_register WHERE code = upper(btrim(coalesce(_code, '')));
  IF NOT FOUND OR r.status = 'unknown' THEN act := 'block'; why := 'unknown_obligation';
  ELSIF _provider_collecting IS NULL OR _tax_cents IS NULL OR _tax_cents < 0 THEN act := 'block'; why := 'calculation_failed';
  ELSIF r.status = 'registration_required' THEN act := 'block'; why := 'registration_required';
  ELSIF r.status = 'registered' THEN
    IF _provider_collecting THEN act := 'collect'; why := 'registered'; ELSE act := 'block'; why := 'registered_but_provider_not_collecting'; END IF;
  ELSIF _tax_cents > 0 OR _provider_collecting THEN act := 'block'; why := 'register_and_provider_disagree';
  ELSE act := 'allow_no_tax'; why := r.status || ': ' || r.reason;
  END IF;
  IF _record AND act <> 'collect' THEN
    INSERT INTO public.tax_checkout_decisions(code, action, reason, order_ref, environment)
    VALUES (nullif(upper(btrim(coalesce(_code, ''))), ''), act, why, _order_ref, CASE WHEN _environment = 'live' THEN 'live' ELSE 'sandbox' END);
  END IF;
  RETURN jsonb_build_object('action', act, 'reason', why);
END $$;
REVOKE ALL ON FUNCTION public.tax_checkout_decision(text, boolean, integer, text, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.tax_checkout_decision(text, boolean, integer, text, text, boolean) TO service_role;

-- Owner Tax Center: sales and payment counts per jurisdiction over the last 12 months against the Owner's thresholds.
CREATE FUNCTION public.owner_tax_nexus_progress() RETURNS TABLE (
  code text, name text, status text, sales_cents bigint, transactions bigint, tax_collected_cents bigint,
  nexus_sales_cents bigint, nexus_transactions integer, pct_of_threshold integer, alert text
) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'owner'::public.app_role) THEN RAISE EXCEPTION 'Only the Owner can read tax figures'; END IF;
  RETURN QUERY
  WITH s AS (
    SELECT r.code AS c, coalesce(sum(round(o.amount * 100)), 0)::bigint AS sales, count(o.id)::bigint AS n, coalesce(sum(o.tax_cents), 0)::bigint AS tax
    FROM public.tax_state_register r
    LEFT JOIN public.orders o ON o.payment_status = 'paid' AND o.paid_at >= now() - interval '12 months'
      AND upper(btrim(coalesce(o.ship_country, 'US'))) IN ('US', 'USA', '')
      AND upper(btrim(o.ship_state)) IN (r.code, upper(r.name))
    GROUP BY r.code
  ), p AS (
    SELECT r.*, s.sales, s.n, s.tax,
      greatest(CASE WHEN r.nexus_sales_cents IS NULL THEN NULL ELSE floor(s.sales * 100.0 / r.nexus_sales_cents) END,
               CASE WHEN r.nexus_transactions IS NULL THEN NULL ELSE floor(s.n * 100.0 / r.nexus_transactions) END)::integer AS pct
    FROM public.tax_state_register r JOIN s ON s.c = r.code
  )
  SELECT p.code, p.name, p.status, p.sales, p.n, p.tax, p.nexus_sales_cents, p.nexus_transactions, p.pct,
    CASE WHEN p.status IN ('registered', 'no_sales_tax') THEN 'none'
         WHEN p.pct IS NULL THEN 'threshold_not_set'
         WHEN p.pct >= 100 THEN 'reached'
         WHEN p.pct >= p.warn_at_pct THEN 'approaching' ELSE 'none' END
  FROM p ORDER BY p.code;
END $$;
REVOKE ALL ON FUNCTION public.owner_tax_nexus_progress() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owner_tax_nexus_progress() TO authenticated;

-- Every jurisdiction starts as "unknown" (blocked) until the Owner records its status. No legal status is assumed here.
INSERT INTO public.tax_state_register(code, name, kind) VALUES
('AL','Alabama','state'),('AK','Alaska','state'),('AZ','Arizona','state'),('AR','Arkansas','state'),('CA','California','state'),('CO','Colorado','state'),
('CT','Connecticut','state'),('DE','Delaware','state'),('FL','Florida','state'),('GA','Georgia','state'),('HI','Hawaii','state'),('ID','Idaho','state'),
('IL','Illinois','state'),('IN','Indiana','state'),('IA','Iowa','state'),('KS','Kansas','state'),('KY','Kentucky','state'),('LA','Louisiana','state'),
('ME','Maine','state'),('MD','Maryland','state'),('MA','Massachusetts','state'),('MI','Michigan','state'),('MN','Minnesota','state'),('MS','Mississippi','state'),
('MO','Missouri','state'),('MT','Montana','state'),('NE','Nebraska','state'),('NV','Nevada','state'),('NH','New Hampshire','state'),('NJ','New Jersey','state'),
('NM','New Mexico','state'),('NY','New York','state'),('NC','North Carolina','state'),('ND','North Dakota','state'),('OH','Ohio','state'),('OK','Oklahoma','state'),
('OR','Oregon','state'),('PA','Pennsylvania','state'),('RI','Rhode Island','state'),('SC','South Carolina','state'),('SD','South Dakota','state'),('TN','Tennessee','state'),
('TX','Texas','state'),('UT','Utah','state'),('VT','Vermont','state'),('VA','Virginia','state'),('WA','Washington','state'),('WV','West Virginia','state'),
('WI','Wisconsin','state'),('WY','Wyoming','state'),('DC','District of Columbia','district'),
('PR','Puerto Rico','territory'),('GU','Guam','territory'),('VI','U.S. Virgin Islands','territory'),('AS','American Samoa','territory'),('MP','Northern Mariana Islands','territory');

COMMIT;
