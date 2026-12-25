-- PB Bazaar real payments (Owner direction, Dec 24 2026). PREPARED, NOT APPLIED.
-- Applying this changes nothing a shopper or staff member can see: the release switch starts OFF, and while it is off
-- the database refuses a real PB Bazaar order exactly as it does today. It adds two tables, four functions and one
-- trigger, widens one check, and replaces one function (the Tax Center progress step). No existing row is changed.

-- 1. The release switch. One row; only the server reads it and only the Owner changes it, with a written note.
CREATE TABLE public.bazaar_payment_release (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  live_enabled boolean NOT NULL DEFAULT false,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.bazaar_payment_release DEFAULT VALUES;

CREATE TABLE public.bazaar_payment_release_history (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  live_enabled boolean NOT NULL,
  note text NOT NULL CHECK (length(btrim(note)) >= 10),
  changed_by uuid NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.bazaar_payment_release ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bazaar_payment_release_history ENABLE ROW LEVEL SECURITY;
-- No policy: members and visitors read and write nothing here, whatever default grants exist.
-- The server may only read the switch; it is changed solely through the Owner step below.
REVOKE ALL ON public.bazaar_payment_release, public.bazaar_payment_release_history FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.bazaar_payment_release, public.bazaar_payment_release_history TO service_role;

CREATE FUNCTION public.bazaar_payment_release_history_locked() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN RAISE EXCEPTION 'PB Bazaar payment release history cannot be changed or removed'; END $$;
CREATE TRIGGER bazaar_payment_release_history_locked BEFORE UPDATE OR DELETE ON public.bazaar_payment_release_history
  FOR EACH ROW EXECUTE FUNCTION public.bazaar_payment_release_history_locked();

-- Server only: is PB Bazaar allowed to take a real payment right now?
CREATE FUNCTION public.bazaar_live_payments_enabled() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT COALESCE((SELECT r.live_enabled FROM public.bazaar_payment_release r), false) $$;
REVOKE ALL ON FUNCTION public.bazaar_live_payments_enabled() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bazaar_live_payments_enabled() TO service_role;

-- Owner only: the switch and what real PB Bazaar payments have brought in so far.
CREATE FUNCTION public.owner_bazaar_payment_release() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE r public.bazaar_payment_release%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'owner'::public.app_role) THEN RAISE EXCEPTION 'Only the Owner can read the PB Bazaar payment release'; END IF;
  SELECT * INTO r FROM public.bazaar_payment_release;
  RETURN jsonb_build_object('live_enabled', COALESCE(r.live_enabled, false), 'updated_at', r.updated_at,
    'real_paid_orders', (SELECT count(*) FROM public.bazaar_orders o WHERE o.environment = 'live' AND o.paid_at IS NOT NULL),
    'real_paid_cents', (SELECT COALESCE(sum(o.total_cents), 0) FROM public.bazaar_orders o WHERE o.environment = 'live' AND o.paid_at IS NOT NULL),
    'real_unpaid_open', (SELECT count(*) FROM public.bazaar_orders o WHERE o.environment = 'live' AND o.status = 'pending_payment'));
END $$;
REVOKE ALL ON FUNCTION public.owner_bazaar_payment_release() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owner_bazaar_payment_release() TO authenticated;

-- Owner only, with the personal staff code unlocked in this session (checked here, so a direct call cannot skip it):
-- open or close real PB Bazaar payments. Every change is kept with its note.
CREATE FUNCTION public.owner_set_bazaar_live_payments(_on boolean, _note text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'owner'::public.app_role) THEN RAISE EXCEPTION 'Only the Owner can open or close PB Bazaar payments'; END IF;
  IF NOT public.staff_code_unlocked() THEN RAISE EXCEPTION 'Enter your staff authorization code to continue'; END IF;
  IF _on IS NULL THEN RAISE EXCEPTION 'Choose on or off'; END IF;
  IF length(btrim(COALESCE(_note, ''))) < 10 THEN RAISE EXCEPTION 'Write a note of at least 10 characters'; END IF;
  UPDATE public.bazaar_payment_release SET live_enabled = _on, updated_by = auth.uid(), updated_at = now();
  INSERT INTO public.bazaar_payment_release_history(live_enabled, note, changed_by) VALUES (_on, btrim(_note), auth.uid());
  RETURN _on;
END $$;
REVOKE ALL ON FUNCTION public.owner_set_bazaar_live_payments(boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owner_set_bazaar_live_payments(boolean, text) TO authenticated;

-- 2. A PB Bazaar order may now be a test order or a real one. Which one is fixed when it is created.
ALTER TABLE public.bazaar_orders DROP CONSTRAINT bazaar_orders_environment_check;
ALTER TABLE public.bazaar_orders ADD CONSTRAINT bazaar_orders_environment_check CHECK (environment IN ('sandbox', 'live'));

-- 3. The guard, for every caller including the server: a real order is created only while the switch is on, and an
--    order never changes between test and real. Orders that already exist keep working when the switch goes off, so a
--    payment already made is never refused.
CREATE FUNCTION public.bazaar_orders_environment_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.environment IS DISTINCT FROM OLD.environment THEN RAISE EXCEPTION 'BAZAAR_ENVIRONMENT_FIXED: a PB Bazaar order cannot change between test and real'; END IF;
    RETURN NEW;
  END IF;
  IF NEW.environment = 'live' AND NOT public.bazaar_live_payments_enabled() THEN
    RAISE EXCEPTION 'BAZAAR_LIVE_NOT_RELEASED: real PB Bazaar payments are not open';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.bazaar_orders_environment_guard() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER bazaar_orders_environment_guard BEFORE INSERT OR UPDATE OF environment ON public.bazaar_orders
  FOR EACH ROW EXECUTE FUNCTION public.bazaar_orders_environment_guard();

-- 4. Tax Center: real PB Bazaar sales count toward each state's 12-month totals beside Marketplace and Live sales.
--    Test PB Bazaar orders, unpaid orders and cancelled (fully returned) orders are never counted. Same columns as before.
CREATE OR REPLACE FUNCTION public.owner_tax_nexus_progress() RETURNS TABLE (
  code text, name text, status text, sales_cents bigint, transactions bigint, tax_collected_cents bigint,
  nexus_sales_cents bigint, nexus_transactions integer, pct_of_threshold integer, alert text
) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'owner'::public.app_role) THEN RAISE EXCEPTION 'Only the Owner can read tax figures'; END IF;
  RETURN QUERY
  WITH x AS (
    SELECT upper(btrim(o.ship_state)) AS st, round(o.amount * 100)::bigint AS cents, o.tax_cents::bigint AS taxed
    FROM public.orders o
    WHERE o.payment_status = 'paid' AND o.paid_at >= now() - interval '12 months'
      AND upper(btrim(coalesce(o.ship_country, 'US'))) IN ('US', 'USA', '')
    UNION ALL
    SELECT upper(btrim(coalesce(b.tax_state, b.shipping_region))), b.subtotal_cents::bigint, b.tax_cents::bigint
    FROM public.bazaar_orders b
    WHERE b.environment = 'live' AND b.paid_at >= now() - interval '12 months'
      AND b.status IN ('awaiting_fulfillment_approval', 'paid_inventory_exception', 'fulfillment_authorized', 'shipped', 'delivered')
      AND upper(btrim(coalesce(b.shipping_country, 'US'))) IN ('US', 'USA', '')
  ), s AS (
    SELECT r.code AS c, coalesce(sum(x.cents), 0)::bigint AS sales, count(x.st)::bigint AS n, coalesce(sum(x.taxed), 0)::bigint AS tax
    FROM public.tax_state_register r
    LEFT JOIN x ON x.st IN (r.code, upper(r.name))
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
