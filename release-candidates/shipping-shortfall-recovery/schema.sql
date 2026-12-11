-- Shipping shortfall recovery — candidate, NOT applied live.
-- Connects a seller's CONFIRMED shipping shortfall (release-candidates/shipping-margin-revenue) to the seller debt
-- ledger (release-candidates/local-pickup-protection), so it is recovered from that seller's own future earnings,
-- oldest debt first, by the recovery step that already exists. Nothing here takes money by itself.
-- Never touches other sellers, buyer funds, collected tax or the Company Protection Reserve.
-- Off until the Owner switches it on. Repeatable.
DO $$ BEGIN
  IF to_regclass('public.shipping_shortfall_cases') IS NULL OR to_regprocedure('public.record_shipping_shortfall_recovery(uuid,bigint,text,text)') IS NULL THEN
    RAISE EXCEPTION 'install shipping-margin-revenue first'; END IF;
  IF to_regclass('public.seller_debts') IS NULL OR to_regprocedure('public.recover_seller_debt(uuid,bigint,uuid,text)') IS NULL THEN
    RAISE EXCEPTION 'install local-pickup-protection first'; END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.shipping_recovery_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  enabled boolean NOT NULL DEFAULT false,
  -- which label records may become a debt: real labels in production, test labels only in the team test copy
  environment text NOT NULL DEFAULT 'production' CHECK (environment IN ('production','test')),
  -- time the seller has to dispute before the amount is added to Amounts Owed (Owner-adjustable)
  dispute_window_hours integer NOT NULL DEFAULT 72 CHECK (dispute_window_hours BETWEEN 0 AND 720),
  updated_by uuid, updated_at timestamptz NOT NULL DEFAULT now());
INSERT INTO public.shipping_recovery_settings(id) VALUES (true) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS public.shipping_recovery_settings_history (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, enabled boolean NOT NULL, environment text NOT NULL,
  dispute_window_hours integer NOT NULL, changed_by uuid, changed_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS public.shipping_shortfall_debt_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, order_id uuid NOT NULL, environment text NOT NULL, seller_id uuid NOT NULL, debt_id uuid,
  kind text NOT NULL CHECK (kind IN ('posted','reduced','recovered','return_due')),
  amount_cents bigint NOT NULL CHECK (amount_cents > 0), reference text NOT NULL UNIQUE, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS shipping_shortfall_debt_events_order_idx ON public.shipping_shortfall_debt_events(order_id, environment);

REVOKE ALL ON public.shipping_recovery_settings, public.shipping_recovery_settings_history, public.shipping_shortfall_debt_events FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.shipping_recovery_settings, public.shipping_recovery_settings_history, public.shipping_shortfall_debt_events TO authenticated;
GRANT ALL ON public.shipping_recovery_settings, public.shipping_recovery_settings_history, public.shipping_shortfall_debt_events TO service_role;
ALTER TABLE public.shipping_recovery_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shipping_recovery_settings_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shipping_shortfall_debt_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Owner and admins read shipping recovery settings" ON public.shipping_recovery_settings;
CREATE POLICY "Owner and admins read shipping recovery settings" ON public.shipping_recovery_settings FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'owner'::public.app_role) OR public.has_role(auth.uid(), 'admin'::public.app_role));
DROP POLICY IF EXISTS "Owner and admins read shipping recovery history" ON public.shipping_recovery_settings_history;
CREATE POLICY "Owner and admins read shipping recovery history" ON public.shipping_recovery_settings_history FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'owner'::public.app_role) OR public.has_role(auth.uid(), 'admin'::public.app_role));
DROP POLICY IF EXISTS "Seller, owner and admins read shipping debt events" ON public.shipping_shortfall_debt_events;
CREATE POLICY "Seller, owner and admins read shipping debt events" ON public.shipping_shortfall_debt_events FOR SELECT TO authenticated
  USING (seller_id = auth.uid() OR public.has_role(auth.uid(), 'owner'::public.app_role) OR public.has_role(auth.uid(), 'admin'::public.app_role));

CREATE OR REPLACE FUNCTION public.shipping_recovery_records_permanent() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $function$
BEGIN RAISE EXCEPTION 'shipping recovery records are permanent'; END $function$;
DROP TRIGGER IF EXISTS shipping_shortfall_debt_events_permanent ON public.shipping_shortfall_debt_events;
CREATE TRIGGER shipping_shortfall_debt_events_permanent BEFORE UPDATE OR DELETE ON public.shipping_shortfall_debt_events
  FOR EACH ROW EXECUTE FUNCTION public.shipping_recovery_records_permanent();
DROP TRIGGER IF EXISTS shipping_recovery_settings_history_permanent ON public.shipping_recovery_settings_history;
CREATE TRIGGER shipping_recovery_settings_history_permanent BEFORE UPDATE OR DELETE ON public.shipping_recovery_settings_history
  FOR EACH ROW EXECUTE FUNCTION public.shipping_recovery_records_permanent();

-- Owner only: switch recovery on or off and set the dispute time. The environment is set by the server at installation.
CREATE OR REPLACE FUNCTION public.set_shipping_recovery_settings(_enabled boolean, _dispute_window_hours integer)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE _uid uuid := auth.uid();
BEGIN
  IF _uid IS NULL OR NOT public.has_role(_uid, 'owner'::public.app_role) THEN RAISE EXCEPTION 'forbidden: owner only'; END IF;
  IF _enabled IS NULL OR _dispute_window_hours IS NULL OR _dispute_window_hours NOT BETWEEN 0 AND 720 THEN RAISE EXCEPTION 'dispute time must be between 0 and 720 hours'; END IF;
  UPDATE public.shipping_recovery_settings SET enabled = _enabled, dispute_window_hours = _dispute_window_hours, updated_by = _uid, updated_at = now() WHERE id;
  INSERT INTO public.shipping_recovery_settings_history(enabled, environment, dispute_window_hours, changed_by)
  SELECT enabled, environment, dispute_window_hours, _uid FROM public.shipping_recovery_settings WHERE id;
END $function$;
REVOKE ALL ON FUNCTION public.set_shipping_recovery_settings(boolean, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_shipping_recovery_settings(boolean, integer) TO authenticated, service_role;

-- Brings what is posted in Amounts Owed for one order into line with the seller's confirmed share of the shortfall.
--   more is owed  -> one new debt for the difference (after the dispute time, or at once when a reviewer decided)
--   less is owed  -> unrecovered amounts are taken back off, newest first (dispute, review, label refund, PullBid share)
--   already recovered more than is owed now -> recorded as due back to the seller for staff; never a negative debt
-- Running it again changes nothing.
-- Automatic return of an amount recovered above the seller's confirmed share (Owner's rule, Dec 11 2026):
-- first it reduces anything else the seller owes, and the rest is added to their next earnings release.
ALTER TABLE public.shipping_shortfall_debt_events DROP CONSTRAINT IF EXISTS shipping_shortfall_debt_events_kind_check;
ALTER TABLE public.shipping_shortfall_debt_events ADD CONSTRAINT shipping_shortfall_debt_events_kind_check
  CHECK (kind IN ('posted','reduced','recovered','return_due','returned_offset','returned_credit','held','hold_applied','hold_released'));
CREATE TABLE IF NOT EXISTS public.seller_earnings_credits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid NOT NULL,
  amount_cents bigint NOT NULL CHECK (amount_cents > 0), used_cents bigint NOT NULL DEFAULT 0,
  order_id uuid, environment text, reason text NOT NULL, reference text NOT NULL UNIQUE, created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (used_cents BETWEEN 0 AND amount_cents));
CREATE INDEX IF NOT EXISTS seller_earnings_credits_open_idx ON public.seller_earnings_credits(seller_id, created_at) WHERE used_cents < amount_cents;
CREATE TABLE IF NOT EXISTS public.seller_earnings_credit_uses (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, credit_id uuid NOT NULL REFERENCES public.seller_earnings_credits(id), seller_id uuid NOT NULL,
  amount_cents bigint NOT NULL CHECK (amount_cents > 0), source_order_id uuid, reference text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (reference, credit_id));
CREATE INDEX IF NOT EXISTS seller_earnings_credit_uses_reference_idx ON public.seller_earnings_credit_uses(reference);
REVOKE ALL ON public.seller_earnings_credits, public.seller_earnings_credit_uses FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.seller_earnings_credits, public.seller_earnings_credit_uses TO authenticated;
GRANT ALL ON public.seller_earnings_credits, public.seller_earnings_credit_uses TO service_role;
ALTER TABLE public.seller_earnings_credits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seller_earnings_credit_uses ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Seller, owner and admins read earnings credits" ON public.seller_earnings_credits;
CREATE POLICY "Seller, owner and admins read earnings credits" ON public.seller_earnings_credits FOR SELECT TO authenticated
  USING (seller_id = auth.uid() OR public.has_role(auth.uid(), 'owner'::public.app_role) OR public.has_role(auth.uid(), 'admin'::public.app_role));
DROP POLICY IF EXISTS "Seller, owner and admins read earnings credit uses" ON public.seller_earnings_credit_uses;
CREATE POLICY "Seller, owner and admins read earnings credit uses" ON public.seller_earnings_credit_uses FOR SELECT TO authenticated
  USING (seller_id = auth.uid() OR public.has_role(auth.uid(), 'owner'::public.app_role) OR public.has_role(auth.uid(), 'admin'::public.app_role));
DROP TRIGGER IF EXISTS seller_earnings_credit_uses_permanent ON public.seller_earnings_credit_uses;
CREATE TRIGGER seller_earnings_credit_uses_permanent BEFORE UPDATE OR DELETE ON public.seller_earnings_credit_uses
  FOR EACH ROW EXECUTE FUNCTION public.shipping_recovery_records_permanent();

-- Called by recover_seller_debt at every earnings release: adds the seller's waiting credits to what is paid out.
-- The same release reference always answers with the same amount and never uses a credit twice.
CREATE OR REPLACE FUNCTION public.seller_earnings_credits_apply(_seller uuid, _source_order uuid, _key text)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE c public.seller_earnings_credits%ROWTYPE; _total bigint := 0; _take bigint;
BEGIN
  IF _seller IS NULL OR COALESCE(_key,'') = '' THEN RETURN 0; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('seller_debt:' || _seller::text, 0));
  IF EXISTS (SELECT 1 FROM public.seller_earnings_credit_uses WHERE reference = _key) THEN
    RETURN (SELECT COALESCE(sum(amount_cents),0)::bigint FROM public.seller_earnings_credit_uses WHERE reference = _key AND seller_id = _seller);
  END IF;
  FOR c IN SELECT * FROM public.seller_earnings_credits WHERE seller_id = _seller AND used_cents < amount_cents ORDER BY created_at, id FOR UPDATE LOOP
    _take := c.amount_cents - c.used_cents;
    UPDATE public.seller_earnings_credits SET used_cents = amount_cents WHERE id = c.id;
    INSERT INTO public.seller_earnings_credit_uses(credit_id, seller_id, amount_cents, source_order_id, reference) VALUES (c.id, _seller, _take, _source_order, _key);
    _total := _total + _take;
  END LOOP;
  RETURN _total;
END $function$;
REVOKE ALL ON FUNCTION public.seller_earnings_credits_apply(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.seller_earnings_credits_apply(uuid, uuid, text) TO service_role;

-- Amounts held during the dispute time (Owner's rule, Dec 11 2026). While a seller may still dispute a shipping
-- cost difference, only that amount is kept back from the earnings being released; it is NOT a deduction yet.
-- When the dispute time ends or a reviewer decides, the held amount settles what is confirmed and anything
-- above it goes back to the seller's next earnings. A hold is the seller's money until then, never company funds.
CREATE TABLE IF NOT EXISTS public.seller_shipping_holds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid NOT NULL, order_id uuid NOT NULL, environment text NOT NULL,
  amount_cents bigint NOT NULL CHECK (amount_cents > 0), applied_cents bigint NOT NULL DEFAULT 0, released_cents bigint NOT NULL DEFAULT 0,
  source_order_id uuid, release_key text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (release_key, order_id, environment),
  CHECK (applied_cents >= 0 AND released_cents >= 0 AND applied_cents + released_cents <= amount_cents));
CREATE INDEX IF NOT EXISTS seller_shipping_holds_order_idx ON public.seller_shipping_holds(order_id, environment);
CREATE INDEX IF NOT EXISTS seller_shipping_holds_key_idx ON public.seller_shipping_holds(release_key);
REVOKE ALL ON public.seller_shipping_holds FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.seller_shipping_holds TO authenticated;
GRANT ALL ON public.seller_shipping_holds TO service_role;
ALTER TABLE public.seller_shipping_holds ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Seller, owner and admins read shipping holds" ON public.seller_shipping_holds;
CREATE POLICY "Seller, owner and admins read shipping holds" ON public.seller_shipping_holds FOR SELECT TO authenticated
  USING (seller_id = auth.uid() OR public.has_role(auth.uid(), 'owner'::public.app_role) OR public.has_role(auth.uid(), 'admin'::public.app_role));

-- Called by recover_seller_debt at every earnings release, after amounts already owed were taken: keeps back only
-- what this seller may still owe for shipping cost differences that are inside their dispute time.
-- Nothing is held for a disputed amount, an amount under review, a test label, or another seller.
-- The same release reference always answers with the same amount.
CREATE OR REPLACE FUNCTION public.shipping_shortfall_hold_take(_seller uuid, _earnings_cents bigint, _source_order uuid, _key text)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE s public.shipping_recovery_settings%ROWTYPE; c public.shipping_shortfall_cases%ROWTYPE; p record;
  _left bigint := GREATEST(COALESCE(_earnings_cents,0),0); _need bigint; _take bigint; _total bigint := 0; _n bigint; _prefix text;
BEGIN
  IF _seller IS NULL OR COALESCE(_key,'') = '' THEN RETURN 0; END IF;
  IF EXISTS (SELECT 1 FROM public.seller_shipping_holds WHERE release_key = _key) THEN
    RETURN (SELECT COALESCE(sum(amount_cents),0)::bigint FROM public.seller_shipping_holds WHERE release_key = _key AND seller_id = _seller);
  END IF;
  SELECT * INTO s FROM public.shipping_recovery_settings WHERE id;
  IF NOT FOUND OR NOT s.enabled OR _left <= 0 THEN RETURN 0; END IF;
  FOR c IN SELECT * FROM public.shipping_shortfall_cases x WHERE x.seller_id = _seller AND x.environment = s.environment AND x.state = 'seller_responsible'
             AND x.created_at + make_interval(hours => s.dispute_window_hours) > now() ORDER BY x.created_at, x.order_id LOOP
    EXIT WHEN _left <= 0;
    -- a case being changed right now (a dispute, a decision, a refund) is skipped; the next release looks again
    CONTINUE WHEN NOT pg_try_advisory_xact_lock(hashtextextended('shipping-margin:' || c.order_id::text, 0));
    CONTINUE WHEN NOT EXISTS (SELECT 1 FROM public.shipping_shortfall_cases x WHERE x.order_id = c.order_id AND x.environment = c.environment AND x.state = 'seller_responsible');
    SELECT * INTO p FROM public.order_shipping_position(c.order_id, c.environment);
    _prefix := 'shipfall:' || c.order_id::text || ':' || c.environment || ':';
    _need := COALESCE(p.seller_shortfall_cents, 0)
      - COALESCE((SELECT sum(amount_cents) FROM public.seller_debts WHERE kind = 'shipping_adjustment' AND order_id = c.order_id AND left(idempotency_key, length(_prefix)) = _prefix), 0)
      - COALESCE((SELECT sum(amount_cents - applied_cents - released_cents) FROM public.seller_shipping_holds h WHERE h.order_id = c.order_id AND h.environment = c.environment), 0);
    _take := LEAST(_left, _need);
    CONTINUE WHEN _take <= 0;
    INSERT INTO public.seller_shipping_holds(seller_id, order_id, environment, amount_cents, source_order_id, release_key)
    VALUES (_seller, c.order_id, c.environment, _take, _source_order, _key);
    SELECT count(*) + 1 INTO _n FROM public.shipping_shortfall_debt_events e WHERE e.order_id = c.order_id AND e.environment = c.environment AND e.kind = 'held';
    INSERT INTO public.shipping_shortfall_debt_events(order_id, environment, seller_id, kind, amount_cents, reference)
    VALUES (c.order_id, c.environment, _seller, 'held', _take, _prefix || 'held:' || _n::text);
    PERFORM public.shipping_shortfall_notify(_seller, c.order_id, '$' || to_char(_take / 100.0, 'FM999990.00')
      || ' of your earnings is being held for a shipping cost difference while you can still dispute it. It is not a deduction yet: if it is not owed, it is added back to your next earnings.');
    _left := _left - _take; _total := _total + _take;
  END LOOP;
  RETURN _total;
END $function$;
REVOKE ALL ON FUNCTION public.shipping_shortfall_hold_take(uuid, bigint, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shipping_shortfall_hold_take(uuid, bigint, uuid, text) TO service_role;

CREATE OR REPLACE FUNCTION public.shipping_shortfall_sync_debt(_order_id uuid, _environment text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE s public.shipping_recovery_settings%ROWTYPE; c public.shipping_shortfall_cases%ROWTYPE; p record; d public.seller_debts%ROWTYPE;
  _prefix text := 'shipfall:' || _order_id::text || ':' || COALESCE(_environment,'') || ':';
  _posted bigint; _target bigint; _n bigint; _debt uuid; _cut bigint; _take bigint; _due bigint; _add bigint := 0; _less bigint := 0; _until timestamptz; _ret bigint; _off bigint; _rest bigint;
  h public.seller_shipping_holds%ROWTYPE; _waiting boolean := false; _open bigint; _keep bigint; _room bigint; _key text; _freed bigint := 0;
BEGIN
  SELECT * INTO s FROM public.shipping_recovery_settings WHERE id;
  IF NOT FOUND OR NOT s.enabled OR s.environment IS DISTINCT FROM _environment OR NOT public.pickup_programme_enabled() THEN
    RETURN jsonb_build_object('off', true); END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('shipping-margin:' || _order_id::text, 0));
  SELECT * INTO c FROM public.shipping_shortfall_cases x WHERE x.order_id = _order_id AND x.environment = _environment;
  IF NOT FOUND THEN RETURN jsonb_build_object('none', true); END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('seller_debt:' || c.seller_id::text, 0));
  SELECT * INTO p FROM public.order_shipping_position(_order_id, _environment);
  _target := COALESCE(p.seller_shortfall_cents, 0);
  SELECT COALESCE(sum(amount_cents), 0) INTO _posted FROM public.seller_debts
   WHERE kind = 'shipping_adjustment' AND order_id = _order_id AND left(idempotency_key, length(_prefix)) = _prefix;
  IF _target > _posted THEN
    _until := c.created_at + make_interval(hours => s.dispute_window_hours);
    IF c.state = 'seller_responsible' AND _until > now() THEN
      _waiting := true;
    ELSE
    _add := _target - _posted;
    SELECT count(*) + 1 INTO _n FROM public.shipping_shortfall_debt_events e WHERE e.order_id = _order_id AND e.environment = _environment AND e.kind = 'posted';
    _debt := public.seller_debt_add(c.seller_id, 'shipping_adjustment', _add, _order_id, NULL, _prefix || _n::text,
                                    'Shipping label cost more than the buyer paid for shipping');
    INSERT INTO public.shipping_shortfall_debt_events(order_id, environment, seller_id, debt_id, kind, amount_cents, reference)
    VALUES (_order_id, _environment, c.seller_id, _debt, 'posted', _add, _prefix || 'posted:' || _n::text);
    PERFORM public.shipping_shortfall_notify(c.seller_id, _order_id, 'A shipping cost difference of $' || to_char(_add / 100.0, 'FM999990.00')
      || ' was added to Amounts Owed. It is recovered from your future earnings; nothing is taken from your bank account or card.');
    -- What was held during the dispute time settles this amount now, so it is never taken a second time.
    _room := _add;
    FOR h IN SELECT * FROM public.seller_shipping_holds x WHERE x.order_id = _order_id AND x.environment = _environment
               AND x.applied_cents + x.released_cents < x.amount_cents ORDER BY x.created_at, x.id FOR UPDATE LOOP
      EXIT WHEN _room <= 0;
      _take := LEAST(_room, h.amount_cents - h.applied_cents - h.released_cents);
      _key := 'shiphold:' || h.id::text || ':' || _n::text;
      UPDATE public.seller_shipping_holds SET applied_cents = applied_cents + _take WHERE id = h.id;
      UPDATE public.seller_debts SET recovered_cents = recovered_cents + _take WHERE id = _debt;
      INSERT INTO public.seller_debt_recoveries(debt_id, seller_id, amount_cents, source_order_id, idempotency_key) VALUES (_debt, c.seller_id, _take, h.source_order_id, _key);
      PERFORM public.shipping_shortfall_debt_recovered(_debt, _take, _key);
      INSERT INTO public.shipping_shortfall_debt_events(order_id, environment, seller_id, debt_id, kind, amount_cents, reference)
      VALUES (_order_id, _environment, c.seller_id, _debt, 'hold_applied', _take, _prefix || 'hold_applied:' || h.id::text || ':' || _n::text);
      _room := _room - _take;
    END LOOP;
    END IF;
  ELSIF _target < _posted THEN
    _cut := _posted - _target;
    FOR d IN SELECT * FROM public.seller_debts WHERE kind = 'shipping_adjustment' AND order_id = _order_id
               AND left(idempotency_key, length(_prefix)) = _prefix ORDER BY created_at DESC, id DESC FOR UPDATE LOOP
      EXIT WHEN _cut <= 0;
      _take := LEAST(_cut, d.amount_cents - d.recovered_cents);
      CONTINUE WHEN _take <= 0;
      IF _take = d.amount_cents THEN DELETE FROM public.seller_debts WHERE id = d.id;
      ELSE UPDATE public.seller_debts SET amount_cents = amount_cents - _take WHERE id = d.id; END IF;
      SELECT count(*) + 1 INTO _n FROM public.shipping_shortfall_debt_events e WHERE e.order_id = _order_id AND e.environment = _environment AND e.kind = 'reduced';
      INSERT INTO public.shipping_shortfall_debt_events(order_id, environment, seller_id, debt_id, kind, amount_cents, reference)
      VALUES (_order_id, _environment, c.seller_id, d.id, 'reduced', _take, _prefix || 'reduced:' || _n::text);
      _cut := _cut - _take; _less := _less + _take;
    END LOOP;
    IF _cut > 0 THEN
      -- What is left was already recovered from the seller. Counting every earlier return keeps this to once.
      SELECT COALESCE(sum(amount_cents), 0) INTO _due FROM public.shipping_shortfall_debt_events e
       WHERE e.order_id = _order_id AND e.environment = _environment AND e.kind IN ('return_due','returned_offset','returned_credit');
      IF _cut > _due THEN
        _ret := _cut - _due;
        SELECT count(*) + 1 INTO _n FROM public.shipping_shortfall_debt_events e WHERE e.order_id = _order_id AND e.environment = _environment AND e.kind IN ('returned_offset','returned_credit');
        -- First: it may reduce ONLY this same seller's other confirmed, undisputed shipping amounts, oldest first
        -- (Owner's rule, Dec 11 2026). Penalties, fees and every other kind of amount owed are never touched by it.
        _off := 0; _rest := _ret; _key := 'shipreturn:' || _order_id::text || ':' || COALESCE(_environment,'') || ':' || _n::text;
        FOR d IN SELECT * FROM public.seller_debts x WHERE x.seller_id = c.seller_id AND x.kind = 'shipping_adjustment' AND x.order_id IS DISTINCT FROM _order_id
                   AND x.idempotency_key LIKE 'shipfall:%:' || COALESCE(_environment,'') || ':%' AND x.recovered_cents < x.amount_cents ORDER BY x.created_at, x.id FOR UPDATE LOOP
          EXIT WHEN _rest <= 0;
          _take := LEAST(_rest, d.amount_cents - d.recovered_cents);
          UPDATE public.seller_debts SET recovered_cents = recovered_cents + _take WHERE id = d.id;
          INSERT INTO public.seller_debt_recoveries(debt_id, seller_id, amount_cents, source_order_id, idempotency_key) VALUES (d.id, c.seller_id, _take, _order_id, _key);
          PERFORM public.shipping_shortfall_debt_recovered(d.id, _take, _key || ':' || d.id::text);
          _off := _off + _take; _rest := _rest - _take;
        END LOOP;
        IF _off > 0 THEN
          INSERT INTO public.shipping_shortfall_debt_events(order_id, environment, seller_id, kind, amount_cents, reference)
          VALUES (_order_id, _environment, c.seller_id, 'returned_offset', _off, _prefix || 'returned_offset:' || _n::text);
        END IF;
        -- Then: the rest waits as a credit and is added to the seller's next earnings release.
        IF _rest > 0 THEN
          INSERT INTO public.seller_earnings_credits(seller_id, amount_cents, order_id, environment, reason, reference)
          VALUES (c.seller_id, _rest, _order_id, _environment, 'Shipping cost difference returned', _prefix || 'credit:' || _n::text);
          INSERT INTO public.shipping_shortfall_debt_events(order_id, environment, seller_id, kind, amount_cents, reference)
          VALUES (_order_id, _environment, c.seller_id, 'returned_credit', _rest, _prefix || 'returned_credit:' || _n::text);
        END IF;
        -- The shipping record no longer counts the returned part as settled by the seller.
        UPDATE public.shipping_shortfall_cases x SET recovered_cents = GREATEST(x.recovered_cents - _ret, 0), updated_at = now()
         WHERE x.order_id = _order_id AND x.environment = _environment;
        PERFORM public.shipping_shortfall_notify(c.seller_id, _order_id, 'A shipping cost difference of $' || to_char(_ret / 100.0, 'FM999990.00')
          || ' was returned to you'
          || CASE WHEN _off > 0 AND _rest > 0 THEN ': $' || to_char(_off / 100.0, 'FM999990.00') || ' reduced other shipping amounts you owe and $' || to_char(_rest / 100.0, 'FM999990.00') || ' will be added to your next earnings.'
                  WHEN _off > 0 THEN '. It reduced other shipping amounts you owe.' ELSE '. It will be added to your next earnings.' END);
      END IF;
    END IF;
  END IF;
  -- Held amounts: keep only what may still become owed; everything above that goes back to the seller's next earnings.
  SELECT * INTO c FROM public.shipping_shortfall_cases x WHERE x.order_id = _order_id AND x.environment = _environment;
  SELECT COALESCE(sum(x.amount_cents - x.applied_cents - x.released_cents), 0) INTO _open FROM public.seller_shipping_holds x WHERE x.order_id = _order_id AND x.environment = _environment;
  IF _open > 0 THEN
    _keep := CASE WHEN c.state = 'seller_responsible' AND _waiting THEN GREATEST(_target - _posted, 0)
                  WHEN c.state = 'disputed' THEN GREATEST(COALESCE(p.shortfall_cents, 0) - COALESCE(p.platform_expense_cents, 0) - c.recovered_cents, 0)
                  ELSE 0 END;
    _cut := _open - _keep;
    FOR h IN SELECT * FROM public.seller_shipping_holds x WHERE x.order_id = _order_id AND x.environment = _environment
               AND x.applied_cents + x.released_cents < x.amount_cents ORDER BY x.created_at DESC, x.id DESC FOR UPDATE LOOP
      EXIT WHEN _cut <= 0;
      _take := LEAST(_cut, h.amount_cents - h.applied_cents - h.released_cents);
      UPDATE public.seller_shipping_holds SET released_cents = released_cents + _take WHERE id = h.id;
      SELECT count(*) + 1 INTO _n FROM public.shipping_shortfall_debt_events e WHERE e.order_id = _order_id AND e.environment = _environment AND e.kind = 'hold_released';
      INSERT INTO public.seller_earnings_credits(seller_id, amount_cents, order_id, environment, reason, reference)
      VALUES (c.seller_id, _take, _order_id, _environment, 'Shipping amount held during the dispute time, released', _prefix || 'holdcredit:' || _n::text);
      INSERT INTO public.shipping_shortfall_debt_events(order_id, environment, seller_id, kind, amount_cents, reference)
      VALUES (_order_id, _environment, c.seller_id, 'hold_released', _take, _prefix || 'hold_released:' || _n::text);
      _cut := _cut - _take; _freed := _freed + _take;
    END LOOP;
    IF _freed > 0 THEN
      PERFORM public.shipping_shortfall_notify(c.seller_id, _order_id, '$' || to_char(_freed / 100.0, 'FM999990.00')
        || ' that was held for a shipping cost difference is not owed and was released. It will be added to your next earnings.');
    END IF;
  END IF;
  IF _waiting THEN RETURN jsonb_build_object('waiting', true, 'until', _until, 'target_cents', _target, 'posted_cents', 0, 'reduced_cents', 0, 'released_cents', _freed); END IF;
  RETURN jsonb_build_object('target_cents', _target, 'posted_cents', _add, 'reduced_cents', _less, 'released_cents', _freed);
END $function$;
REVOKE ALL ON FUNCTION public.shipping_shortfall_sync_debt(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shipping_shortfall_sync_debt(uuid, text) TO service_role;

-- Called by recover_seller_debt for each amount it takes against a shipping debt: the shipping case records it once.
-- If the case is being changed at that moment (a dispute, a decision, a refund) the recovery stops and is tried again
-- later, so nothing is taken against an amount that is no longer confirmed.
CREATE OR REPLACE FUNCTION public.shipping_shortfall_debt_recovered(_debt uuid, _cents bigint, _key text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE d public.seller_debts%ROWTYPE; _env text;
BEGIN
  SELECT * INTO d FROM public.seller_debts WHERE id = _debt;
  IF NOT FOUND OR d.kind <> 'shipping_adjustment' OR d.order_id IS NULL OR d.idempotency_key NOT LIKE 'shipfall:%' THEN RETURN; END IF;
  _env := split_part(d.idempotency_key, ':', 3);
  IF NOT pg_try_advisory_xact_lock(hashtextextended('shipping-margin:' || d.order_id::text, 0)) THEN
    RAISE EXCEPTION 'this shipping record is being updated; try again' USING ERRCODE = '40001'; END IF;
  PERFORM public.record_shipping_shortfall_recovery(d.order_id, _cents, 'debt:' || _key, _env);
  INSERT INTO public.shipping_shortfall_debt_events(order_id, environment, seller_id, debt_id, kind, amount_cents, reference)
  VALUES (d.order_id, _env, d.seller_id, d.id, 'recovered', _cents, 'recovered:' || _key) ON CONFLICT (reference) DO NOTHING;
END $function$;
REVOKE ALL ON FUNCTION public.shipping_shortfall_debt_recovered(uuid, bigint, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shipping_shortfall_debt_recovered(uuid, bigint, text) TO service_role;

-- Every change to a case (opened, disputed, decided, amount changed, cleared) brings Amounts Owed into line at once.
-- A failure here never blocks the label or the review; it is recorded for staff and the scheduled step tries again.
CREATE OR REPLACE FUNCTION public.shipping_shortfall_case_sync_debt() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  BEGIN
    PERFORM public.shipping_shortfall_sync_debt(NEW.order_id, NEW.environment);
  EXCEPTION WHEN OTHERS THEN
    BEGIN
      INSERT INTO public.financial_integrity_alerts(severity, kind, order_id, details)
      VALUES ('high', 'shipping_debt_sync_failed', NEW.order_id, jsonb_build_object('error', left(SQLERRM, 200)));
    EXCEPTION WHEN OTHERS THEN NULL; END;
  END;
  RETURN NULL;
END $function$;
REVOKE ALL ON FUNCTION public.shipping_shortfall_case_sync_debt() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS shipping_shortfall_case_sync_debt ON public.shipping_shortfall_cases;
CREATE TRIGGER shipping_shortfall_case_sync_debt AFTER INSERT OR UPDATE OF shortfall_cents, state, platform_share_cents
  ON public.shipping_shortfall_cases FOR EACH ROW EXECUTE FUNCTION public.shipping_shortfall_case_sync_debt();

-- Scheduled: posts the amounts whose dispute time has passed and re-checks every open case. Repeat-safe.
CREATE OR REPLACE FUNCTION public.shipping_shortfall_debts_due() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE s public.shipping_recovery_settings%ROWTYPE; c record; r jsonb; _cases integer := 0; _posted bigint := 0; _reduced bigint := 0;
BEGIN
  SELECT * INTO s FROM public.shipping_recovery_settings WHERE id;
  IF NOT FOUND OR NOT s.enabled OR NOT public.pickup_programme_enabled() THEN RETURN jsonb_build_object('off', true, 'cases', 0, 'posted_cents', 0, 'reduced_cents', 0); END IF;
  FOR c IN SELECT x.order_id FROM public.shipping_shortfall_cases x WHERE x.environment = s.environment
             AND (x.state <> 'cleared' OR EXISTS (SELECT 1 FROM public.seller_debts sd WHERE sd.kind = 'shipping_adjustment' AND sd.order_id = x.order_id)
                  OR EXISTS (SELECT 1 FROM public.seller_shipping_holds sh WHERE sh.order_id = x.order_id AND sh.environment = x.environment AND sh.applied_cents + sh.released_cents < sh.amount_cents))
           ORDER BY x.created_at LOOP
    r := public.shipping_shortfall_sync_debt(c.order_id, s.environment);
    _cases := _cases + 1; _posted := _posted + COALESCE((r->>'posted_cents')::bigint, 0); _reduced := _reduced + COALESCE((r->>'reduced_cents')::bigint, 0);
  END LOOP;
  RETURN jsonb_build_object('cases', _cases, 'posted_cents', _posted, 'reduced_cents', _reduced);
END $function$;
REVOKE ALL ON FUNCTION public.shipping_shortfall_debts_due() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shipping_shortfall_debts_due() TO service_role;
