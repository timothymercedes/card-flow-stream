-- Local Pickup real payments and real ID checks (Owner direction, Dec 24-25 2026). PREPARED, NOT APPLIED.
-- Applying this changes nothing a member can see or pay: both switches start OFF, the Local Pickup programme stays
-- off, and while a switch is off the database refuses a real pickup payment and a paid ID check exactly as today.
-- It adds three tables, eleven functions and two triggers, and replaces two functions (the pickup payment steps).
-- No existing row is changed.

-- 1. The release switches. One row; only the server reads it and only the Owner changes it, with a written note.
CREATE TABLE public.pickup_payment_release (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  live_payments_enabled boolean NOT NULL DEFAULT false,
  paid_id_checks_enabled boolean NOT NULL DEFAULT false,
  -- Failed ID checks one member may run in 30 days before a further try is refused; each finished check is billed by the ID check provider.
  id_check_limit_30d integer NOT NULL DEFAULT 3 CHECK (id_check_limit_30d BETWEEN 1 AND 10),
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.pickup_payment_release DEFAULT VALUES;

CREATE TABLE public.pickup_payment_release_history (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  what text NOT NULL CHECK (what IN ('payments', 'id_checks', 'id_check_limit')),
  value text NOT NULL,
  note text NOT NULL CHECK (length(btrim(note)) >= 10),
  changed_by uuid NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT now()
);

-- 2. One row per ID check a member starts with the ID check provider. PullBid Live keeps the provider's reference and
--    the result only: never the document, its number or the selfie.
CREATE TABLE public.pickup_identity_checks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  environment text NOT NULL CHECK (environment IN ('sandbox', 'live')),
  reference text UNIQUE,
  status text NOT NULL DEFAULT 'started' CHECK (status IN ('started', 'verified', 'failed', 'cancelled')),
  failure_code text,
  document_expires_on date,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);
CREATE UNIQUE INDEX pickup_identity_checks_one_open ON public.pickup_identity_checks(user_id, environment) WHERE status = 'started';
CREATE INDEX pickup_identity_checks_user ON public.pickup_identity_checks(user_id, started_at DESC);

ALTER TABLE public.pickup_payment_release ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pickup_payment_release_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pickup_identity_checks ENABLE ROW LEVEL SECURITY;
-- No policy: members and visitors read and write nothing here. The server may only read; every change goes through the steps below.
REVOKE ALL ON public.pickup_payment_release, public.pickup_payment_release_history, public.pickup_identity_checks FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.pickup_payment_release, public.pickup_payment_release_history, public.pickup_identity_checks TO service_role;

CREATE FUNCTION public.pickup_payment_release_history_locked() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN RAISE EXCEPTION 'Local Pickup release history cannot be changed or removed'; END $$;
CREATE TRIGGER pickup_payment_release_history_locked BEFORE UPDATE OR DELETE ON public.pickup_payment_release_history
  FOR EACH ROW EXECUTE FUNCTION public.pickup_payment_release_history_locked();

-- Server only: may a real pickup payment start, and may a paid ID check start, right now?
CREATE FUNCTION public.pickup_live_payments_enabled() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT COALESCE((SELECT r.live_payments_enabled FROM public.pickup_payment_release r), false) $$;
CREATE FUNCTION public.pickup_paid_id_checks_enabled() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT COALESCE((SELECT r.paid_id_checks_enabled FROM public.pickup_payment_release r), false) $$;
REVOKE ALL ON FUNCTION public.pickup_live_payments_enabled(), public.pickup_paid_id_checks_enabled() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_live_payments_enabled(), public.pickup_paid_id_checks_enabled() TO service_role;

-- Owner only: both switches, the programme switch, and what real pickups and real ID checks have amounted to so far.
CREATE FUNCTION public.owner_pickup_payment_release() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE r public.pickup_payment_release%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'owner'::public.app_role) THEN RAISE EXCEPTION 'Only the Owner can read the Local Pickup release'; END IF;
  SELECT * INTO r FROM public.pickup_payment_release;
  RETURN jsonb_build_object(
    'live_payments_enabled', COALESCE(r.live_payments_enabled, false), 'paid_id_checks_enabled', COALESCE(r.paid_id_checks_enabled, false),
    'id_check_limit_30d', r.id_check_limit_30d, 'updated_at', r.updated_at,
    'programme_enabled', COALESCE((SELECT s.enabled FROM public.pickup_protection_settings s), false),
    'real_paid_pickups', (SELECT count(*) FROM public.pickup_checkouts c WHERE c.environment = 'live' AND c.status = 'paid'),
    'real_paid_cents', (SELECT COALESCE(sum(c.total_cents), 0) FROM public.pickup_checkouts c WHERE c.environment = 'live' AND c.status = 'paid'),
    'real_waiting_payment', (SELECT count(*) FROM public.pickup_checkouts c WHERE c.environment = 'live' AND c.status IN ('open', 'quoted')),
    'real_id_checks_finished', (SELECT count(*) FROM public.pickup_identity_checks i WHERE i.environment = 'live' AND i.status IN ('verified', 'failed')),
    'real_id_checks_passed', (SELECT count(*) FROM public.pickup_identity_checks i WHERE i.environment = 'live' AND i.status = 'verified'),
    'real_id_checks_open', (SELECT count(*) FROM public.pickup_identity_checks i WHERE i.environment = 'live' AND i.status = 'started'));
END $$;
REVOKE ALL ON FUNCTION public.owner_pickup_payment_release() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owner_pickup_payment_release() TO authenticated;

-- Owner only, with the personal staff code unlocked in this session (checked here, so a direct call cannot skip it):
-- open or close real pickup payments ('payments') or paid ID checks ('id_checks'). Every change is kept with its note.
CREATE FUNCTION public.owner_set_pickup_release(_what text, _on boolean, _note text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'owner'::public.app_role) THEN RAISE EXCEPTION 'Only the Owner can open or close Local Pickup payments and ID checks'; END IF;
  IF NOT public.staff_code_unlocked() THEN RAISE EXCEPTION 'Enter your staff authorization code to continue'; END IF;
  IF _what IS NULL OR _what NOT IN ('payments', 'id_checks') THEN RAISE EXCEPTION 'Choose payments or ID checks'; END IF;
  IF _on IS NULL THEN RAISE EXCEPTION 'Choose on or off'; END IF;
  IF length(btrim(COALESCE(_note, ''))) < 10 THEN RAISE EXCEPTION 'Write a note of at least 10 characters'; END IF;
  IF _what = 'payments' THEN UPDATE public.pickup_payment_release SET live_payments_enabled = _on, updated_by = auth.uid(), updated_at = now();
  ELSE UPDATE public.pickup_payment_release SET paid_id_checks_enabled = _on, updated_by = auth.uid(), updated_at = now(); END IF;
  INSERT INTO public.pickup_payment_release_history(what, value, note, changed_by) VALUES (_what, CASE WHEN _on THEN 'on' ELSE 'off' END, btrim(_note), auth.uid());
  RETURN _on;
END $$;
-- Owner only: how many failed ID checks one member may run in 30 days (1 to 10).
CREATE FUNCTION public.owner_set_pickup_id_check_limit(_limit integer, _note text) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'owner'::public.app_role) THEN RAISE EXCEPTION 'Only the Owner can open or close Local Pickup payments and ID checks'; END IF;
  IF NOT public.staff_code_unlocked() THEN RAISE EXCEPTION 'Enter your staff authorization code to continue'; END IF;
  IF _limit IS NULL OR _limit < 1 OR _limit > 10 THEN RAISE EXCEPTION 'The limit must be between 1 and 10'; END IF;
  IF length(btrim(COALESCE(_note, ''))) < 10 THEN RAISE EXCEPTION 'Write a note of at least 10 characters'; END IF;
  UPDATE public.pickup_payment_release SET id_check_limit_30d = _limit, updated_by = auth.uid(), updated_at = now();
  INSERT INTO public.pickup_payment_release_history(what, value, note, changed_by) VALUES ('id_check_limit', _limit::text, btrim(_note), auth.uid());
  RETURN _limit;
END $$;
REVOKE ALL ON FUNCTION public.owner_set_pickup_release(text, boolean, text), public.owner_set_pickup_id_check_limit(integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owner_set_pickup_release(text, boolean, text), public.owner_set_pickup_id_check_limit(integer, text) TO authenticated;

-- 3. ID checks. A check with test documents counts only on the separate testing database; a real check only on this
--    one. So a test document can never approve a real member, and a real (billed) check never starts while closed.
CREATE FUNCTION public.pickup_identity_check_kind_allowed(_environment text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE _environment WHEN 'sandbox' THEN public.pickup_test_database_allowed() WHEN 'live' THEN NOT public.pickup_test_database_allowed() ELSE false END $$;

-- Server only: a member starts an ID check. Answers the row to use; an unfinished check from the last 24 hours is
-- continued instead of starting (and paying for) another one.
CREATE FUNCTION public.pickup_identity_check_start(_user uuid, _environment text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE c public.pickup_identity_checks%ROWTYPE; _limit integer; _done integer;
BEGIN
  IF _user IS NULL OR NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = _user) THEN RAISE EXCEPTION 'member not found'; END IF;
  IF NOT public.pickup_identity_check_kind_allowed(_environment) THEN RAISE EXCEPTION 'PICKUP_ID_CHECKS_CLOSED: ID checks are not available here'; END IF;
  IF _environment = 'live' AND NOT public.pickup_paid_id_checks_enabled() THEN RAISE EXCEPTION 'PICKUP_ID_CHECKS_CLOSED: ID checks are not open yet'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('pickup-id-check:' || _user::text, 0));
  IF public.pickup_identity_valid(_user) THEN RAISE EXCEPTION 'PICKUP_ID_ALREADY_VERIFIED: your ID is already verified'; END IF;
  SELECT * INTO c FROM public.pickup_identity_checks WHERE user_id = _user AND environment = _environment AND status = 'started' FOR UPDATE;
  IF FOUND THEN
    IF c.started_at > now() - interval '24 hours' THEN RETURN jsonb_build_object('check_id', c.id, 'reference', c.reference, 'resumed', true); END IF;
    UPDATE public.pickup_identity_checks SET status = 'cancelled', failure_code = 'not_finished_in_time', finished_at = now() WHERE id = c.id;
  END IF;
  SELECT r.id_check_limit_30d INTO _limit FROM public.pickup_payment_release r;
  SELECT count(*) INTO _done FROM public.pickup_identity_checks i WHERE i.user_id = _user AND i.environment = _environment
    AND i.status = 'failed' AND i.finished_at > now() - interval '30 days';
  IF _done >= COALESCE(_limit, 3) THEN RAISE EXCEPTION 'PICKUP_ID_CHECK_LIMIT: too many failed ID checks in the last 30 days'; END IF;
  INSERT INTO public.pickup_identity_checks(user_id, environment) VALUES (_user, _environment) RETURNING * INTO c;
  RETURN jsonb_build_object('check_id', c.id, 'reference', NULL, 'resumed', false);
END $$;

-- Server only: remember the provider's reference for a started check (once).
CREATE FUNCTION public.pickup_identity_check_attach(_check uuid, _reference text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF COALESCE(btrim(_reference), '') = '' THEN RAISE EXCEPTION 'a provider reference is required'; END IF;
  UPDATE public.pickup_identity_checks SET reference = btrim(_reference) WHERE id = _check AND status = 'started' AND (reference IS NULL OR reference = btrim(_reference));
  IF NOT FOUND THEN RAISE EXCEPTION 'this ID check cannot take a reference'; END IF;
  RETURN true;
END $$;

-- Server only: record what the provider answered, once. A pass approves the member's ID for Local Pickup and records
-- when the document expires; anything else approves nothing. Works while the switch is off, so a check a member
-- already completed (and that was already billed) is never thrown away.
CREATE FUNCTION public.pickup_identity_check_finish(_reference text, _outcome text, _document_expires_on date, _failure_code text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE c public.pickup_identity_checks%ROWTYPE; _result text := _outcome; _code text := NULLIF(left(btrim(COALESCE(_failure_code, '')), 80), '');
BEGIN
  IF _outcome IS NULL OR _outcome NOT IN ('verified', 'failed', 'cancelled') THEN RAISE EXCEPTION 'unknown ID check result'; END IF;
  SELECT * INTO c FROM public.pickup_identity_checks WHERE reference = _reference FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ID check not found'; END IF;
  IF c.status <> 'started' THEN RETURN jsonb_build_object('already', true, 'status', c.status, 'user_id', c.user_id); END IF;
  IF NOT public.pickup_identity_check_kind_allowed(c.environment) THEN RAISE EXCEPTION 'PICKUP_ID_CHECKS_CLOSED: this ID check does not belong to this database'; END IF;
  IF _result = 'verified' AND _document_expires_on IS NOT NULL AND _document_expires_on < current_date THEN _result := 'failed'; _code := 'document_expired'; END IF;
  UPDATE public.pickup_identity_checks SET status = _result, failure_code = CASE WHEN _result = 'verified' THEN NULL ELSE _code END,
    document_expires_on = CASE WHEN _result = 'verified' THEN _document_expires_on END, finished_at = now() WHERE id = c.id;
  IF _result = 'verified' THEN
    UPDATE public.profiles SET id_status = 'approved' WHERE id = c.user_id AND id_status IS DISTINCT FROM 'approved';
    PERFORM public.pickup_identity_verified(c.user_id, _document_expires_on, CASE c.environment WHEN 'live' THEN 'stripe_identity' ELSE 'stripe_identity_test' END, _reference);
  END IF;
  RETURN jsonb_build_object('already', false, 'status', _result, 'user_id', c.user_id, 'valid', public.pickup_identity_valid(c.user_id));
END $$;
REVOKE ALL ON FUNCTION public.pickup_identity_check_kind_allowed(text), public.pickup_identity_check_start(uuid, text), public.pickup_identity_check_attach(uuid, text),
  public.pickup_identity_check_finish(text, text, date, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_identity_check_start(uuid, text), public.pickup_identity_check_attach(uuid, text),
  public.pickup_identity_check_finish(text, text, date, text) TO service_role;

-- 4. The guard, for every caller including the server: a pickup checkout never changes between test and real, a real
--    one is created only on this database while the switch is on, and a test one only on the testing database.
--    Checkouts that already exist keep working when the switch goes off, so a payment already made is never refused.
CREATE FUNCTION public.pickup_checkouts_environment_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.environment IS DISTINCT FROM OLD.environment THEN RAISE EXCEPTION 'PICKUP_ENVIRONMENT_FIXED: a pickup checkout cannot change between test and real'; END IF;
    RETURN NEW;
  END IF;
  IF NEW.environment = 'live' AND (public.pickup_test_database_allowed() OR NOT public.pickup_live_payments_enabled()) THEN
    RAISE EXCEPTION 'real pickup payments are not released';
  END IF;
  IF NEW.environment = 'sandbox' AND NOT public.pickup_test_database_allowed() THEN
    RAISE EXCEPTION 'Test pickup payments require the isolated testing database';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.pickup_checkouts_environment_guard() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER pickup_checkouts_environment_guard BEFORE INSERT OR UPDATE OF environment ON public.pickup_checkouts
  FOR EACH ROW EXECUTE FUNCTION public.pickup_checkouts_environment_guard();

-- 5. The two payment steps, identical to today's except for their first lines (which kind of payment this database
--    takes) and one addition: a pickup order now records the pickup place's state, so the sale counts toward that
--    state's totals in the Tax Center. The street address is still never copied to the order.
CREATE OR REPLACE FUNCTION public.pickup_checkout_open(_buyer uuid, _listing uuid, _merchandise_cents bigint, _seller_payout_cents bigint, _environment text, _policy_version text, _accepted_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _seller uuid; _title text; _image text; _city text; _state text; _stock integer; _sold integer; _order uuid; c public.pickup_checkouts%ROWTYPE; s public.pickup_protection_settings%ROWTYPE;
BEGIN IF _environment = 'sandbox' AND NOT public.pickup_test_database_allowed() THEN RAISE EXCEPTION 'Test pickup payments require the isolated testing database'; END IF;
  SELECT * INTO s FROM public.pickup_protection_settings;
  IF NOT s.enabled THEN RAISE EXCEPTION 'local pickup protection is switched off'; END IF;
  IF _environment IS DISTINCT FROM 'sandbox' AND (_environment IS DISTINCT FROM 'live' OR public.pickup_test_database_allowed() OR NOT public.pickup_live_payments_enabled()) THEN RAISE EXCEPTION 'real pickup payments are not released'; END IF;
  SELECT l.seller_id, l.title, l.image_url, GREATEST(COALESCE(l.quantity,1),1), COALESCE(l.sold_count,0), p.city, p.state INTO _seller, _title, _image, _stock, _sold, _city, _state FROM public.listings l JOIN public.listing_pickup_options o ON o.listing_id = l.id AND o.mode <> 'shipping'
    JOIN public.pickup_places p ON p.id = o.place_id AND p.active WHERE l.id = _listing;
  IF NOT FOUND THEN RAISE EXCEPTION 'this item is not offered for local pickup'; END IF;
  -- Dec 12 2026: Local Pickup is for members' fixed-price Marketplace listings. PB Hub and PB Bazaar are company retail, an auction
  -- is paid through the auction, and a listing closed by a sale or a completed trade is no longer for sale.
  IF EXISTS (SELECT 1 FROM public.listings l WHERE l.id = _listing AND l.channel IS DISTINCT FROM 'marketplace') THEN RAISE EXCEPTION 'this item is not offered for local pickup'; END IF;
  IF EXISTS (SELECT 1 FROM public.listings l WHERE l.id = _listing AND COALESCE(l.is_auction, false)) THEN RAISE EXCEPTION 'auction items are paid for through the auction'; END IF;
  IF EXISTS (SELECT 1 FROM public.listings l WHERE l.id = _listing AND l.closed_at IS NOT NULL) THEN RAISE EXCEPTION 'this item has already been sold'; END IF;
  IF _buyer IS NULL OR _buyer = _seller THEN RAISE EXCEPTION 'you cannot buy your own item'; END IF;
  IF COALESCE(_merchandise_cents,0) <= 0 OR COALESCE(_seller_payout_cents,-1) < 0 OR _seller_payout_cents > _merchandise_cents THEN RAISE EXCEPTION 'the item price is not valid'; END IF;
  IF COALESCE(btrim(_policy_version),'') = '' OR _accepted_at IS NULL THEN RAISE EXCEPTION 'the pickup policy was not accepted'; END IF;
  IF NOT public.pickup_identity_valid(_buyer) THEN RAISE EXCEPTION 'verify your ID before paying for a local pickup'; END IF;
  IF NOT public.pickup_identity_valid(_seller) THEN RAISE EXCEPTION 'this seller cannot offer local pickup right now'; END IF;
  IF public.pickup_suspended(_buyer) OR public.pickup_suspended(_seller) THEN RAISE EXCEPTION 'local pickup is suspended for a participant'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('pickup-checkout:' || _listing::text, 0));
  PERFORM public.pickup_checkout_expire_due(_listing);
  -- Stock is the listing's own (shared with shipping sales): nothing can be sold twice, and a listing with several units can sell that many.
  IF _sold >= _stock OR (SELECT count(*) FROM public.pickup_checkouts WHERE listing_id = _listing AND status = 'paid'
              AND refunded_merchandise_cents < merchandise_cents) >= _stock THEN RAISE EXCEPTION 'this item has already been sold'; END IF;
  SELECT * INTO c FROM public.pickup_checkouts WHERE listing_id = _listing AND status IN ('open','quoted') FOR UPDATE;
  IF FOUND THEN
    IF c.buyer_id <> _buyer THEN RAISE EXCEPTION 'someone else is paying for this item right now'; END IF;
    -- The same buyer starting again: the earlier attempt is closed so only one payment page can ever be valid.
    UPDATE public.pickup_checkouts SET status = 'cancelled', closed_reason = 'the buyer started again' WHERE order_id = c.order_id;
    PERFORM public.compensation_release('pickup:' || c.order_id::text);
    UPDATE public.orders SET status = 'cancelled' WHERE id = c.order_id AND payment_status <> 'paid';
  END IF;
  -- The order carries its listing, so the existing stock, sold-out and Vault ownership rules apply to a pickup exactly as to a shipped sale.
  -- Nothing is shipped: the delivery fields the orders table requires say so, with the public pickup city only (never the address).
  INSERT INTO public.orders(seller_id, buyer_id, listing_id, quantity, item_image_url, title, amount, seller_payout_amount, payment_status, status, shipping_amount, tracking_number, shipping_status,
    ship_name, ship_address, ship_city, ship_zip, ship_state)
  VALUES (_seller, _buyer, _listing, 1, _image, COALESCE(_title, 'Local Pickup item'), _merchandise_cents / 100.0, _seller_payout_cents / 100.0, 'pending', 'pending', 0, NULL, 'pending_shipment',
    'Local Pickup', 'In-person handover (no shipping)', COALESCE(_city, 'Local Pickup'), '', NULLIF(upper(btrim(_state)), '')) RETURNING id INTO _order;
  INSERT INTO public.pickup_checkouts(order_id, buyer_id, seller_id, listing_id, environment, merchandise_cents, seller_payout_cents, protection_fee_cents, policy_version, policy_accepted_at, expires_at)
  VALUES (_order, _buyer, _seller, _listing, _environment, _merchandise_cents, _seller_payout_cents, public.pickup_protection_fee_cents(_merchandise_cents), btrim(_policy_version), _accepted_at, now() + interval '32 minutes');
  RETURN jsonb_build_object('order_id', _order, 'previous_session', c.session_reference);
END $function$;
CREATE OR REPLACE FUNCTION public.pickup_checkout_paid(_order_id uuid, _payment_reference text, _paid_cents bigint, _currency text, _environment text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE c public.pickup_checkouts%ROWTYPE;
BEGIN IF _environment = 'sandbox' AND NOT public.pickup_test_database_allowed() THEN RAISE EXCEPTION 'Test pickup payments require the isolated testing database'; END IF;
  IF _environment IS DISTINCT FROM 'sandbox' AND (_environment IS DISTINCT FROM 'live' OR public.pickup_test_database_allowed()) THEN RAISE EXCEPTION 'real pickup payments are not taken on this database'; END IF;
  IF COALESCE(btrim(_payment_reference),'') = '' THEN RAISE EXCEPTION 'a payment reference is required'; END IF;
  SELECT * INTO c FROM public.pickup_checkouts WHERE order_id = _order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'PICKUP_PAYMENT_REJECTED: no pickup checkout exists for this payment'; END IF;
  IF c.status = 'paid' AND c.payment_reference = _payment_reference THEN RETURN jsonb_build_object('already', true, 'tax_cents', c.tax_cents, 'tax_reference', c.tax_reference, 'tax_transaction_reference', c.tax_transaction_reference); END IF;
  IF c.status = 'returned' AND c.payment_reference = _payment_reference THEN RAISE EXCEPTION 'PICKUP_PAYMENT_REJECTED: this payment was already sent back'; END IF;
  IF c.status <> 'quoted' THEN RAISE EXCEPTION 'PICKUP_PAYMENT_REJECTED: the checkout is %', c.status; END IF;
  IF c.expires_at + interval '10 minutes' < now() THEN RAISE EXCEPTION 'PICKUP_PAYMENT_REJECTED: the payment window ended'; END IF;
  IF _environment IS DISTINCT FROM c.environment OR lower(COALESCE(_currency,'')) <> 'usd' OR _paid_cents IS DISTINCT FROM c.total_cents THEN
    RAISE EXCEPTION 'PICKUP_PAYMENT_REJECTED: the payment does not match the price shown'; END IF;
  UPDATE public.orders SET payment_status = 'paid', paid_at = now(), stripe_payment_intent_id = _payment_reference WHERE id = _order_id;
  UPDATE public.pickup_checkouts SET status = 'paid', payment_reference = _payment_reference, paid_at = now() WHERE order_id = _order_id;
  IF c.tax_cents > 0 THEN
    INSERT INTO public.pickup_tax_ledger(order_id, environment, kind, amount_cents, jurisdiction, reference, idem_key)
    VALUES (_order_id, c.environment, 'collected', c.tax_cents, c.tax_jurisdiction, c.tax_reference, 'collected:' || _order_id::text);
  END IF;
  -- Wallet credit held for this purchase is spent now, exactly once. If it is no longer held, the card payment goes straight back.
  IF c.credit_applied_cents > 0 AND public.compensation_settle('pickup:' || _order_id::text, c.credit_applied_cents) IS DISTINCT FROM c.credit_applied_cents THEN
    RAISE EXCEPTION 'PICKUP_PAYMENT_REJECTED: the wallet credit for this purchase is no longer held'; END IF;
  BEGIN
    PERFORM public.pickup_begin(_order_id, c.merchandise_cents, c.protection_fee_cents, c.policy_version, c.policy_accepted_at);
  EXCEPTION WHEN raise_exception THEN RAISE EXCEPTION 'PICKUP_PAYMENT_REJECTED: %', SQLERRM; END;
  RETURN jsonb_build_object('already', false, 'tax_cents', c.tax_cents, 'tax_reference', c.tax_reference, 'tax_transaction_reference', NULL);
END $function$;
