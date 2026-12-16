-- Installable form of schema.sql (Dec 12 2026): identical statements, with the three looping blocks written out one statement
-- at a time and the upgrade-only DROP lines left out, because the migration check refuses dynamic statements. First installation only.
-- Local Pickup Protection, Compensation Wallet, Seller Debt and Verification Fund (candidate, NOT applied live).
-- Additive: new service-only tables and functions, two new columns on order_pickup_handoffs, and stricter versions
-- of the two live handover functions (pickup_handoff_status, confirm_pickup_handoff). New pickups and money changes are off
-- until the Owner sets pickup_protection_settings.enabled; already-paid pickups can still finish while it is off.
-- Money is whole cents. Browsers reach none of this directly.

-- ───────────── Owner-adjustable settings (one row) ─────────────
CREATE TABLE IF NOT EXISTS public.pickup_protection_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  enabled boolean NOT NULL DEFAULT false,
  fee_bps integer NOT NULL DEFAULT 200 CHECK (fee_bps BETWEEN 0 AND 10000),
  fee_cap_cents bigint NOT NULL DEFAULT 1000 CHECK (fee_cap_cents >= 0),
  no_show_bps integer NOT NULL DEFAULT 500 CHECK (no_show_bps BETWEEN 0 AND 10000),
  no_show_cap_cents bigint NOT NULL DEFAULT 1500 CHECK (no_show_cap_cents >= 0),
  compensation_bps integer NOT NULL DEFAULT 8000 CHECK (compensation_bps BETWEEN 0 AND 10000),
  seller_verification_fee_cents bigint NOT NULL DEFAULT 500 CHECK (seller_verification_fee_cents >= 0),
  seller_verification_threshold_cents bigint NOT NULL DEFAULT 5000 CHECK (seller_verification_threshold_cents >= 0),
  arrival_radius_ft integer NOT NULL DEFAULT 300 CHECK (arrival_radius_ft > 0),
  departure_radius_ft integer NOT NULL DEFAULT 500 CHECK (departure_radius_ft > 0),
  max_accuracy_m integer NOT NULL DEFAULT 30 CHECK (max_accuracy_m > 0),
  max_reading_age_s integer NOT NULL DEFAULT 60 CHECK (max_reading_age_s > 0),
  early_checkin_minutes integer NOT NULL DEFAULT 15 CHECK (early_checkin_minutes >= 0),   -- Owner-confirmed Dec 10 2026
  grace_minutes integer NOT NULL DEFAULT 15 CHECK (grace_minutes >= 0),
  coordination_minutes integer NOT NULL DEFAULT 15 CHECK (coordination_minutes >= 0),
  address_release_minutes integer NOT NULL DEFAULT 10 CHECK (address_release_minutes >= 0),
  schedule_days integer NOT NULL DEFAULT 7 CHECK (schedule_days > 0),
  max_extension_days integer NOT NULL DEFAULT 14 CHECK (max_extension_days > 0),
  reschedule_notice_hours integer NOT NULL DEFAULT 12 CHECK (reschedule_notice_hours >= 0),
  no_show_response_hours integer NOT NULL DEFAULT 24 CHECK (no_show_response_hours > 0),
  rejection_response_hours integer NOT NULL DEFAULT 48 CHECK (rejection_response_hours > 0),
  strike_limit integer NOT NULL DEFAULT 3 CHECK (strike_limit > 0),
  code_ttl_minutes integer NOT NULL DEFAULT 15 CHECK (code_ttl_minutes > 0),             -- Owner-confirmed Dec 10 2026
  payout_hours integer NOT NULL DEFAULT 4 CHECK (payout_hours >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);
INSERT INTO public.pickup_protection_settings(id) VALUES (true) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS public.pickup_protection_settings_history (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, actor uuid NOT NULL, reason text NOT NULL,
  before jsonb NOT NULL, after jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now());

CREATE OR REPLACE FUNCTION public.pickup_append_only() RETURNS trigger LANGUAGE plpgsql AS $function$
BEGIN RAISE EXCEPTION 'this record is permanent and cannot be changed or removed'; END $function$;

-- The one server-side switch. Off blocks new pickups and money changes; registered paid pickups can still finish.
CREATE OR REPLACE FUNCTION public.pickup_programme_enabled() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT COALESCE((SELECT enabled FROM public.pickup_protection_settings), false) $function$;

CREATE OR REPLACE FUNCTION public.set_pickup_protection_settings(_actor uuid, _patch jsonb, _reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE s public.pickup_protection_settings%ROWTYPE; n public.pickup_protection_settings%ROWTYPE;
BEGIN
  IF _actor IS NULL OR NOT public.has_role(_actor, 'owner') THEN RAISE EXCEPTION 'only the Owner can change these settings'; END IF;
  IF COALESCE(btrim(_reason),'') = '' THEN RAISE EXCEPTION 'a reason is required'; END IF;
  SELECT * INTO s FROM public.pickup_protection_settings FOR UPDATE;
  n := jsonb_populate_record(s, COALESCE(_patch,'{}'::jsonb) - 'id' - 'updated_at' - 'updated_by');
  n.id := true; n.updated_at := now(); n.updated_by := _actor;
  DELETE FROM public.pickup_protection_settings WHERE id; INSERT INTO public.pickup_protection_settings SELECT n.*;
  INSERT INTO public.pickup_protection_settings_history(actor, reason, before, after) VALUES (_actor, _reason, to_jsonb(s), to_jsonb(n));
  RETURN to_jsonb(n);
END $function$;

CREATE OR REPLACE FUNCTION public.pickup_protection_fee_cents(_merchandise_cents bigint) RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT LEAST(s.fee_cap_cents, round(GREATEST(_merchandise_cents,0) * s.fee_bps / 10000.0)::bigint) FROM public.pickup_protection_settings s $function$;
CREATE OR REPLACE FUNCTION public.pickup_no_show_penalty_cents(_merchandise_cents bigint) RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT LEAST(s.no_show_cap_cents, round(GREATEST(_merchandise_cents,0) * s.no_show_bps / 10000.0)::bigint) FROM public.pickup_protection_settings s $function$;
CREATE OR REPLACE FUNCTION public.pickup_distance_ft(_lat1 double precision, _lng1 double precision, _lat2 double precision, _lng2 double precision)
RETURNS double precision LANGUAGE sql IMMUTABLE AS $function$
  SELECT 2 * (6371008.8 / 0.3048) * asin(LEAST(1, sqrt(power(sin(radians(_lat2 - _lat1) / 2), 2)
    + cos(radians(_lat1)) * cos(radians(_lat2)) * power(sin(radians(_lng2 - _lng1) / 2), 2)))) $function$;
CREATE OR REPLACE FUNCTION public.pickup_notify_staff(_body text, _link text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE r record;
BEGIN
  FOR r IN SELECT DISTINCT user_id FROM public.user_roles WHERE role IN ('owner','admin') LOOP
    BEGIN PERFORM public.notify_user(_user_id => r.user_id, _type => 'system', _category => 'marketplace', _body => _body, _link => _link);
    EXCEPTION WHEN OTHERS THEN NULL; END;
  END LOOP;
END $function$;
CREATE OR REPLACE FUNCTION public.pickup_notify(_user uuid, _body text, _link text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN PERFORM public.notify_user(_user_id => _user, _type => 'order', _category => 'marketplace', _body => _body, _link => _link);
EXCEPTION WHEN OTHERS THEN NULL; END $function$;

-- ───────────── Compensation Wallet (non-withdrawable credit, only ever issued from collected penalties) ─────────────
CREATE TABLE IF NOT EXISTS public.compensation_ledger (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, user_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('credit','reserve','release','redeem','restore')),
  available_delta bigint NOT NULL, reserved_delta bigint NOT NULL DEFAULT 0,
  source_type text NOT NULL, source_id text, idempotency_key text NOT NULL UNIQUE, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS compensation_ledger_user_idx ON public.compensation_ledger(user_id, id DESC);
CREATE TABLE IF NOT EXISTS public.compensation_reservations (
  reference text PRIMARY KEY, user_id uuid NOT NULL, amount_cents bigint NOT NULL CHECK (amount_cents > 0),
  status text NOT NULL DEFAULT 'held' CHECK (status IN ('held','released','settled')),
  redeemed_cents bigint NOT NULL DEFAULT 0, restored_cents bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(), resolved_at timestamptz);
CREATE INDEX IF NOT EXISTS compensation_reservations_user_idx ON public.compensation_reservations(user_id);
CREATE TABLE IF NOT EXISTS public.compensation_prefs (user_id uuid PRIMARY KEY, auto_apply boolean NOT NULL DEFAULT false, updated_at timestamptz NOT NULL DEFAULT now());

CREATE OR REPLACE FUNCTION public.compensation_balance(_user uuid)
RETURNS TABLE(available_cents bigint, reserved_cents bigint, credited_cents bigint, redeemed_cents bigint, restored_cents bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT COALESCE(sum(available_delta),0)::bigint, COALESCE(sum(reserved_delta),0)::bigint,
         COALESCE(sum(available_delta) FILTER (WHERE kind='credit'),0)::bigint,
         COALESCE(-sum(reserved_delta) FILTER (WHERE kind='redeem'),0)::bigint,
         COALESCE(sum(available_delta) FILTER (WHERE kind='restore'),0)::bigint
  FROM public.compensation_ledger WHERE user_id = _user $function$;

-- Internal: only penalty collection calls this, so credit can never exist without collected money behind it.
CREATE OR REPLACE FUNCTION public.compensation_credit(_user uuid, _cents bigint, _source_type text, _source_id text, _key text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  IF _cents IS NULL OR _cents <= 0 THEN RETURN; END IF;
  INSERT INTO public.compensation_ledger(user_id, kind, available_delta, source_type, source_id, idempotency_key)
  VALUES (_user, 'credit', _cents, _source_type, _source_id, _key) ON CONFLICT (idempotency_key) DO NOTHING;
END $function$;

-- Holds credit for one purchase or one winning bid. Never more than is available; asking again returns the same hold.
CREATE OR REPLACE FUNCTION public.compensation_reserve(_user uuid, _cents bigint, _reference text)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE r public.compensation_reservations%ROWTYPE; _avail bigint; _take bigint;
BEGIN
  IF NOT public.pickup_programme_enabled() THEN RETURN 0; END IF;  -- off: no credit is applied, the purchase is untouched
  IF _user IS NULL OR COALESCE(_reference,'') = '' THEN RAISE EXCEPTION 'a member and a reference are required'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('compensation:' || _user::text, 0));
  SELECT * INTO r FROM public.compensation_reservations WHERE reference = _reference;
  IF FOUND THEN
    IF r.user_id <> _user THEN RAISE EXCEPTION 'reference belongs to another member'; END IF;
    RETURN CASE WHEN r.status = 'held' THEN r.amount_cents ELSE 0 END;
  END IF;
  SELECT available_cents INTO _avail FROM public.compensation_balance(_user);
  _take := LEAST(GREATEST(COALESCE(_cents,0),0), _avail);
  IF _take <= 0 THEN RETURN 0; END IF;
  INSERT INTO public.compensation_reservations(reference, user_id, amount_cents) VALUES (_reference, _user, _take);
  INSERT INTO public.compensation_ledger(user_id, kind, available_delta, reserved_delta, source_type, source_id, idempotency_key)
  VALUES (_user, 'reserve', -_take, _take, 'reservation', _reference, 'reserve:' || _reference);
  RETURN _take;
END $function$;

-- Outbid, cancelled or expired: the held credit goes back. Safe to repeat.
CREATE OR REPLACE FUNCTION public.compensation_release(_reference text)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE r public.compensation_reservations%ROWTYPE;
BEGIN
  SELECT * INTO r FROM public.compensation_reservations WHERE reference = _reference FOR UPDATE;
  IF NOT FOUND OR r.status <> 'held' THEN RETURN 0; END IF;
  UPDATE public.compensation_reservations SET status = 'released', resolved_at = now() WHERE reference = _reference;
  INSERT INTO public.compensation_ledger(user_id, kind, available_delta, reserved_delta, source_type, source_id, idempotency_key)
  VALUES (r.user_id, 'release', r.amount_cents, -r.amount_cents, 'reservation', _reference, 'release:' || _reference);
  RETURN r.amount_cents;
END $function$;

-- The purchase was paid: spend up to the final amount, return any rest. Exactly once per reference.
CREATE OR REPLACE FUNCTION public.compensation_settle(_reference text, _final_cents bigint DEFAULT NULL)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE r public.compensation_reservations%ROWTYPE; _spend bigint;
BEGIN
  SELECT * INTO r FROM public.compensation_reservations WHERE reference = _reference FOR UPDATE;
  IF NOT FOUND THEN RETURN 0; END IF;
  IF r.status = 'settled' THEN RETURN r.redeemed_cents; END IF;
  IF r.status <> 'held' THEN RETURN 0; END IF;
  _spend := LEAST(r.amount_cents, GREATEST(COALESCE(_final_cents, r.amount_cents), 0));
  UPDATE public.compensation_reservations SET status = 'settled', redeemed_cents = _spend, resolved_at = now() WHERE reference = _reference;
  INSERT INTO public.compensation_ledger(user_id, kind, available_delta, reserved_delta, source_type, source_id, idempotency_key)
  VALUES (r.user_id, 'redeem', r.amount_cents - _spend, -r.amount_cents, 'reservation', _reference, 'redeem:' || _reference);
  RETURN _spend;
END $function$;

-- A purchase paid with credit was refunded: the credit part returns to the wallet, never as cash, never more than was spent.
CREATE OR REPLACE FUNCTION public.compensation_restore(_reference text, _cents bigint, _key text)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE r public.compensation_reservations%ROWTYPE; _back bigint;
BEGIN
  SELECT * INTO r FROM public.compensation_reservations WHERE reference = _reference FOR UPDATE;
  IF NOT FOUND OR r.status <> 'settled' THEN RETURN 0; END IF;
  IF EXISTS (SELECT 1 FROM public.compensation_ledger WHERE idempotency_key = 'restore:' || _key) THEN RETURN 0; END IF;
  _back := LEAST(GREATEST(COALESCE(_cents,0),0), r.redeemed_cents - r.restored_cents);
  IF _back <= 0 THEN RETURN 0; END IF;
  UPDATE public.compensation_reservations SET restored_cents = restored_cents + _back WHERE reference = _reference;
  INSERT INTO public.compensation_ledger(user_id, kind, available_delta, source_type, source_id, idempotency_key)
  VALUES (r.user_id, 'restore', _back, 'reservation', _reference, 'restore:' || _key);
  RETURN _back;
END $function$;

-- ───────────── Verification Fund (company-owned; an accounting record, not a separate bank account) ─────────────
CREATE TABLE IF NOT EXISTS public.verification_fund_ledger (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('seller_verification_fee','pickup_protection_fee','protection_fee_refund','reclassified_to_penalty','provider_expense','owner_withdrawal')),
  amount_cents bigint NOT NULL, order_id uuid, user_id uuid, actor uuid, note text,
  idempotency_key text NOT NULL UNIQUE, created_at timestamptz NOT NULL DEFAULT now());
CREATE OR REPLACE FUNCTION public.verification_fund_add(_kind text, _cents bigint, _order uuid, _user uuid, _key text, _actor uuid DEFAULT NULL, _note text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  IF COALESCE(_cents,0) = 0 THEN RETURN; END IF;
  INSERT INTO public.verification_fund_ledger(kind, amount_cents, order_id, user_id, actor, note, idempotency_key)
  VALUES (_kind, _cents, _order, _user, _actor, _note, _key) ON CONFLICT (idempotency_key) DO NOTHING;
END $function$;
CREATE OR REPLACE FUNCTION public.verification_fund_summary() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT jsonb_build_object('balance_cents', COALESCE(sum(amount_cents),0),
    'seller_fees_cents', COALESCE(sum(amount_cents) FILTER (WHERE kind='seller_verification_fee'),0),
    'protection_fees_cents', COALESCE(sum(amount_cents) FILTER (WHERE kind='pickup_protection_fee'),0),
    'refunded_cents', COALESCE(-sum(amount_cents) FILTER (WHERE kind='protection_fee_refund'),0),
    'reclassified_cents', COALESCE(-sum(amount_cents) FILTER (WHERE kind='reclassified_to_penalty'),0),
    'provider_expenses_cents', COALESCE(-sum(amount_cents) FILTER (WHERE kind='provider_expense'),0),
    'withdrawn_cents', COALESCE(-sum(amount_cents) FILTER (WHERE kind='owner_withdrawal'),0))
  FROM public.verification_fund_ledger $function$;
-- Records a provider bill or an Owner withdrawal. It moves no money; it can never take the fund below zero.
CREATE OR REPLACE FUNCTION public.verification_fund_record_outflow(_actor uuid, _kind text, _cents bigint, _note text, _key text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE _bal bigint;
BEGIN
  IF _actor IS NULL OR NOT public.has_role(_actor, 'owner') THEN RAISE EXCEPTION 'only the Owner can record this'; END IF;
  IF _kind NOT IN ('provider_expense','owner_withdrawal') THEN RAISE EXCEPTION 'unknown entry'; END IF;
  IF COALESCE(_cents,0) <= 0 OR COALESCE(btrim(_note),'') = '' OR COALESCE(_key,'') = '' THEN RAISE EXCEPTION 'an amount, a note and a reference are required'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('verification_fund', 0));
  IF EXISTS (SELECT 1 FROM public.verification_fund_ledger WHERE idempotency_key = _key) THEN RETURN public.verification_fund_summary(); END IF;
  SELECT COALESCE(sum(amount_cents),0) INTO _bal FROM public.verification_fund_ledger;
  IF _cents > _bal THEN RAISE EXCEPTION 'the fund holds less than that'; END IF;
  PERFORM public.verification_fund_add(_kind, -_cents, NULL, NULL, _key, _actor, _note);
  RETURN public.verification_fund_summary();
END $function$;

-- ───────────── Penalties and Seller Debt ─────────────
CREATE TABLE IF NOT EXISTS public.pickup_penalties (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid NOT NULL UNIQUE, case_id uuid,
  responsible text NOT NULL CHECK (responsible IN ('buyer','seller')), responsible_id uuid NOT NULL, affected_id uuid NOT NULL,
  merchandise_cents bigint NOT NULL, penalty_cents bigint NOT NULL CHECK (penalty_cents >= 0),
  fee_offset_cents bigint NOT NULL DEFAULT 0, refund_merchandise_cents bigint NOT NULL, compensation_bps integer NOT NULL,
  collected_cents bigint NOT NULL DEFAULT 0, compensated_cents bigint NOT NULL DEFAULT 0, revenue_cents bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (collected_cents BETWEEN 0 AND penalty_cents), CHECK (compensated_cents + revenue_cents = collected_cents));
CREATE TABLE IF NOT EXISTS public.pickup_penalty_collections (
  idempotency_key text PRIMARY KEY, penalty_id uuid NOT NULL REFERENCES public.pickup_penalties(id), amount_cents bigint NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS pickup_penalty_collections_penalty_idx ON public.pickup_penalty_collections(penalty_id);

-- Money actually collected against a penalty is split: the affected member's share as wallet credit, the rest as company revenue.
CREATE OR REPLACE FUNCTION public.pickup_penalty_collect(_penalty uuid, _cents bigint, _key text)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE p public.pickup_penalties%ROWTYPE; _add bigint; _comp bigint;
BEGIN
  SELECT * INTO p FROM public.pickup_penalties WHERE id = _penalty FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'penalty not found'; END IF;
  IF EXISTS (SELECT 1 FROM public.pickup_penalty_collections WHERE idempotency_key = _key) THEN RETURN 0; END IF;
  _add := LEAST(GREATEST(COALESCE(_cents,0),0), p.penalty_cents - p.collected_cents);
  IF _add <= 0 THEN RETURN 0; END IF;
  _comp := round((p.collected_cents + _add) * p.compensation_bps / 10000.0)::bigint - p.compensated_cents;
  INSERT INTO public.pickup_penalty_collections(idempotency_key, penalty_id, amount_cents) VALUES (_key, _penalty, _add);
  UPDATE public.pickup_penalties SET collected_cents = collected_cents + _add, compensated_cents = compensated_cents + _comp,
    revenue_cents = revenue_cents + (_add - _comp) WHERE id = _penalty;
  PERFORM public.compensation_credit(p.affected_id, _comp, 'pickup_penalty', _penalty::text, 'penalty:' || _key);
  IF _comp > 0 THEN PERFORM public.pickup_notify(p.affected_id, 'Compensation credit was added to your wallet for a confirmed pickup no-show.', '/wallet'); END IF;
  RETURN _add;
END $function$;

CREATE TABLE IF NOT EXISTS public.seller_debts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('verification_fee','no_show_penalty','commission','processing','shipping_adjustment')),
  amount_cents bigint NOT NULL CHECK (amount_cents > 0), recovered_cents bigint NOT NULL DEFAULT 0,
  order_id uuid, penalty_id uuid REFERENCES public.pickup_penalties(id), note text,
  idempotency_key text NOT NULL UNIQUE, created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (recovered_cents BETWEEN 0 AND amount_cents));
CREATE INDEX IF NOT EXISTS seller_debts_open_idx ON public.seller_debts(seller_id, created_at) WHERE recovered_cents < amount_cents;
CREATE TABLE IF NOT EXISTS public.seller_debt_recoveries (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, debt_id uuid NOT NULL REFERENCES public.seller_debts(id), seller_id uuid NOT NULL,
  amount_cents bigint NOT NULL CHECK (amount_cents > 0), source_order_id uuid, idempotency_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (idempotency_key, debt_id));
CREATE INDEX IF NOT EXISTS seller_debt_recoveries_key_idx ON public.seller_debt_recoveries(idempotency_key);

CREATE OR REPLACE FUNCTION public.seller_debt_add(_seller uuid, _kind text, _cents bigint, _order uuid, _penalty uuid, _key text, _note text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE _id uuid;
BEGIN
  IF NOT public.pickup_programme_enabled() THEN RAISE EXCEPTION 'local pickup protection is switched off'; END IF;
  IF COALESCE(_cents,0) <= 0 THEN RETURN NULL; END IF;
  INSERT INTO public.seller_debts(seller_id, kind, amount_cents, order_id, penalty_id, idempotency_key, note)
  VALUES (_seller, _kind, _cents, _order, _penalty, _key, _note) ON CONFLICT (idempotency_key) DO NOTHING RETURNING id INTO _id;
  IF _id IS NULL THEN SELECT id INTO _id FROM public.seller_debts WHERE idempotency_key = _key; END IF;
  RETURN _id;
END $function$;
CREATE OR REPLACE FUNCTION public.seller_debt_balance(_seller uuid) RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT COALESCE(sum(amount_cents - recovered_cents),0)::bigint FROM public.seller_debts WHERE seller_id = _seller $function$;
CREATE OR REPLACE FUNCTION public.seller_withdrawal_allowed(_seller uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$ SELECT NOT public.pickup_programme_enabled() OR public.seller_debt_balance(_seller) = 0 $function$;

-- Takes what the seller owes PullBid Live out of earnings that are about to be released, oldest debt first.
-- Returns what was recovered and what is left to pay out; the same reference never recovers twice.
CREATE OR REPLACE FUNCTION public.recover_seller_debt(_seller uuid, _earnings_cents bigint, _source_order uuid, _key text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE d public.seller_debts%ROWTYPE; _left bigint := GREATEST(COALESCE(_earnings_cents,0),0); _take bigint; _total bigint := 0; _credit bigint := 0; _held bigint := 0;
  -- shipping-shortfall-recovery package, when installed: waiting credits are added to this release (never to a return itself)
  _credits boolean := false;   -- shipping-shortfall-recovery is not installed; its hooks are left out of this installation
  -- same package: only the amount a seller may still dispute for shipping is kept back from this release, not deducted
  _holds boolean := false;
BEGIN
  IF NOT public.pickup_programme_enabled() THEN  -- off: earnings pass through exactly as they do today
    RETURN jsonb_build_object('recovered_cents', 0, 'payable_cents', GREATEST(COALESCE(_earnings_cents,0),0), 'debt_left_cents', public.seller_debt_balance(_seller), 'already', false, 'off', true);
  END IF;
  IF _seller IS NULL OR COALESCE(_key,'') = '' THEN RAISE EXCEPTION 'a seller and a reference are required'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('seller_debt:' || _seller::text, 0));
  IF EXISTS (SELECT 1 FROM public.seller_debt_recoveries WHERE idempotency_key = _key) THEN
    SELECT COALESCE(sum(amount_cents),0) INTO _total FROM public.seller_debt_recoveries WHERE idempotency_key = _key;
    RETURN jsonb_build_object('recovered_cents', _total, 'payable_cents', GREATEST(COALESCE(_earnings_cents,0) - _total - COALESCE(_held,0), 0) + COALESCE(_credit,0),
      'debt_left_cents', public.seller_debt_balance(_seller), 'already', true, 'credit_cents', COALESCE(_credit,0), 'held_cents', COALESCE(_held,0));
  END IF;
  FOR d IN SELECT * FROM public.seller_debts WHERE seller_id = _seller AND recovered_cents < amount_cents ORDER BY created_at, id FOR UPDATE LOOP
    EXIT WHEN _left <= 0;
    _take := LEAST(_left, d.amount_cents - d.recovered_cents);
    UPDATE public.seller_debts SET recovered_cents = recovered_cents + _take WHERE id = d.id;
    INSERT INTO public.seller_debt_recoveries(debt_id, seller_id, amount_cents, source_order_id, idempotency_key) VALUES (d.id, _seller, _take, _source_order, _key);
    IF d.kind = 'no_show_penalty' AND d.penalty_id IS NOT NULL THEN
      PERFORM public.pickup_penalty_collect(d.penalty_id, _take, _key || ':' || d.id::text);
    ELSIF d.kind = 'verification_fee' THEN
      PERFORM public.verification_fund_add('seller_verification_fee', _take, _source_order, _seller, 'svf:' || _key || ':' || d.id::text);
    END IF;
    _left := _left - _take; _total := _total + _take;
  END LOOP;
  RETURN jsonb_build_object('recovered_cents', _total, 'payable_cents', _left + COALESCE(_credit,0), 'debt_left_cents', public.seller_debt_balance(_seller), 'already', false, 'credit_cents', COALESCE(_credit,0), 'held_cents', COALESCE(_held,0));
END $function$;

-- One-time seller verification fee: owed once combined shipped Marketplace and Live sales reach the threshold.
-- In-person pickup sales never count, so a pickup-only seller is never charged.
CREATE TABLE IF NOT EXISTS public.seller_verification_fees (
  seller_id uuid PRIMARY KEY, debt_id uuid, amount_cents bigint NOT NULL, qualifying_cents bigint NOT NULL, assessed_at timestamptz NOT NULL DEFAULT now());
-- Shipped Marketplace and Live sales that count toward the fee. Anything sold for in-person pickup never counts.
CREATE OR REPLACE FUNCTION public.pickup_seller_qualifying_cents(_seller uuid) RETURNS bigint
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  RETURN (SELECT COALESCE(sum(round(o.amount * 100)),0)::bigint FROM public.orders o
   WHERE o.seller_id = _seller AND o.payment_status = 'paid' AND COALESCE(o.refunded_amount,0) = 0 AND o.status NOT IN ('cancelled','refunded')
     AND NOT EXISTS (SELECT 1 FROM public.order_pickup_handoffs h WHERE h.order_id = o.id)
     AND NOT EXISTS (SELECT 1 FROM public.order_pickup_details d WHERE d.order_id = o.id)
     AND NOT EXISTS (SELECT 1 FROM public.pickup_checkouts c WHERE c.order_id = o.id));
END $function$;
CREATE OR REPLACE FUNCTION public.assess_seller_verification_fee(_seller uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE s public.pickup_protection_settings%ROWTYPE; _q bigint; _debt uuid; _n integer;
BEGIN
  IF NOT public.pickup_programme_enabled() THEN RETURN jsonb_build_object('assessed', false, 'already', false, 'off', true); END IF;
  IF EXISTS (SELECT 1 FROM public.seller_verification_fees WHERE seller_id = _seller) THEN RETURN jsonb_build_object('assessed', false, 'already', true); END IF;
  SELECT * INTO s FROM public.pickup_protection_settings;
  _q := public.pickup_seller_qualifying_cents(_seller);
  IF _q < s.seller_verification_threshold_cents OR s.seller_verification_fee_cents <= 0 THEN
    RETURN jsonb_build_object('assessed', false, 'already', false, 'qualifying_cents', _q);
  END IF;
  INSERT INTO public.seller_verification_fees(seller_id, amount_cents, qualifying_cents) VALUES (_seller, s.seller_verification_fee_cents, _q) ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS _n = ROW_COUNT;
  IF _n = 0 THEN RETURN jsonb_build_object('assessed', false, 'already', true); END IF;
  _debt := public.seller_debt_add(_seller, 'verification_fee', s.seller_verification_fee_cents, NULL, NULL, 'svf:' || _seller::text, 'One-time seller verification and onboarding fee');
  UPDATE public.seller_verification_fees SET debt_id = _debt WHERE seller_id = _seller;
  RETURN jsonb_build_object('assessed', true, 'already', false, 'qualifying_cents', _q, 'amount_cents', s.seller_verification_fee_cents);
END $function$;

-- ───────────── Strikes and Local Pickup suspension ─────────────
CREATE TABLE IF NOT EXISTS public.pickup_strikes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, order_id uuid, case_id uuid, reason text NOT NULL,
  confirmed_by uuid NOT NULL, voided_at timestamptz, voided_by uuid, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (user_id, case_id));
CREATE TABLE IF NOT EXISTS public.pickup_suspensions (
  user_id uuid PRIMARY KEY, suspended_at timestamptz NOT NULL DEFAULT now(), strike_count integer NOT NULL,
  reviewed_by uuid, reviewed_at timestamptz, review_note text, lifted_at timestamptz);
CREATE OR REPLACE FUNCTION public.pickup_suspended(_user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT EXISTS (SELECT 1 FROM public.pickup_suspensions WHERE user_id = _user AND lifted_at IS NULL) $function$;
CREATE OR REPLACE FUNCTION public.pickup_add_strike(_user uuid, _order uuid, _case uuid, _actor uuid, _reason text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE _n integer; _limit integer;
BEGIN
  INSERT INTO public.pickup_strikes(user_id, order_id, case_id, reason, confirmed_by) VALUES (_user, _order, _case, _reason, _actor) ON CONFLICT DO NOTHING;
  SELECT count(*) INTO _n FROM public.pickup_strikes WHERE user_id = _user AND voided_at IS NULL;
  SELECT strike_limit INTO _limit FROM public.pickup_protection_settings;
  IF _n >= _limit THEN
    INSERT INTO public.pickup_suspensions(user_id, strike_count) VALUES (_user, _n)
    ON CONFLICT (user_id) DO UPDATE SET suspended_at = now(), strike_count = EXCLUDED.strike_count, lifted_at = NULL, reviewed_by = NULL, reviewed_at = NULL, review_note = NULL
      WHERE public.pickup_suspensions.lifted_at IS NOT NULL;
    PERFORM public.pickup_notify(_user, 'Local Pickup is suspended on your account after ' || _n || ' confirmed violations. PullBid Live will review it. Your other buying and selling is not affected.', '/pickup');
    PERFORM public.pickup_notify_staff('A member reached ' || _n || ' confirmed Local Pickup strikes and was suspended from Local Pickup. Review required.', '/admin/pickup-protection');
  ELSIF _n = _limit - 1 THEN
    PERFORM public.pickup_notify(_user, 'Final warning: one more confirmed Local Pickup violation suspends Local Pickup on your account.', '/pickup');
  ELSE
    PERFORM public.pickup_notify(_user, 'Official warning: a Local Pickup violation was confirmed on your account.', '/pickup');
  END IF;
  RETURN _n;
END $function$;
CREATE OR REPLACE FUNCTION public.pickup_review_suspension(_actor uuid, _user uuid, _lift boolean, _note text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  IF _actor IS NULL OR NOT (public.has_role(_actor,'owner') OR public.has_role(_actor,'admin')) THEN RAISE EXCEPTION 'only the Owner or an Admin can review a suspension'; END IF;
  IF COALESCE(btrim(_note),'') = '' THEN RAISE EXCEPTION 'a note is required'; END IF;
  UPDATE public.pickup_suspensions SET reviewed_by = _actor, reviewed_at = now(), review_note = _note,
    lifted_at = CASE WHEN _lift THEN now() ELSE NULL END WHERE user_id = _user AND lifted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'no active suspension'; END IF;
  RETURN jsonb_build_object('lifted', _lift);
END $function$;

-- ───────────── Protected pickup order, appointments and evidence ─────────────
CREATE TABLE IF NOT EXISTS public.order_pickup_details (
  order_id uuid PRIMARY KEY REFERENCES public.orders(id) ON DELETE RESTRICT,
  merchandise_cents bigint NOT NULL CHECK (merchandise_cents >= 0), protection_fee_cents bigint NOT NULL CHECK (protection_fee_cents >= 0),
  policy_version text NOT NULL, policy_accepted_at timestamptz NOT NULL,
  paid_at timestamptz NOT NULL DEFAULT now(), deadline_at timestamptz NOT NULL, max_deadline_at timestamptz NOT NULL,
  buyer_extension_at timestamptz, seller_extension_at timestamptz,
  buyer_reschedules integer NOT NULL DEFAULT 0, seller_reschedules integer NOT NULL DEFAULT 0,
  hold_reason text CHECK (hold_reason IN ('safety','rejection','no_show')), held_at timestamptz, cancelled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS public.order_pickup_appointments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid NOT NULL REFERENCES public.order_pickup_details(order_id) ON DELETE RESTRICT,
  proposed_by uuid NOT NULL, starts_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed','confirmed','declined','superseded','expired','cancelled','completed')),
  confirmed_at timestamptz, latitude double precision, longitude double precision, address text,
  coordination_extended_at timestamptz, created_at timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX IF NOT EXISTS order_pickup_appointments_one_confirmed ON public.order_pickup_appointments(order_id) WHERE status = 'confirmed';
CREATE INDEX IF NOT EXISTS order_pickup_appointments_order_idx ON public.order_pickup_appointments(order_id, created_at DESC);
CREATE TABLE IF NOT EXISTS public.order_pickup_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, order_id uuid NOT NULL, appointment_id uuid, user_id uuid,
  kind text NOT NULL CHECK (kind IN ('liveness','arrival','arrival_refused','departure','address_view','coordination','accepted','code_issued','rejected','unsafe','completed','extension')),
  latitude double precision, longitude double precision, accuracy_m numeric, distance_ft numeric, details jsonb,
  created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS order_pickup_events_lookup_idx ON public.order_pickup_events(appointment_id, user_id, kind, id DESC);
CREATE INDEX IF NOT EXISTS order_pickup_events_order_idx ON public.order_pickup_events(order_id, id);
-- Safety check-ins: asked 10, 20 and 30 minutes after both people arrived (Owner-adjustable), and when someone leaves the area.
-- An unanswered check-in is never evidence of danger, fraud or misconduct; nothing is decided from it.
ALTER TABLE public.pickup_protection_settings ADD COLUMN IF NOT EXISTS safety_checkin_interval_minutes integer NOT NULL DEFAULT 10 CHECK (safety_checkin_interval_minutes > 0),
  ADD COLUMN IF NOT EXISTS safety_checkin_count integer NOT NULL DEFAULT 3 CHECK (safety_checkin_count BETWEEN 0 AND 12);
CREATE TABLE IF NOT EXISTS public.pickup_safety_checkins (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid NOT NULL, appointment_id uuid NOT NULL, user_id uuid NOT NULL,
  source text NOT NULL CHECK (source IN ('timed','departure','member')), slot integer NOT NULL,
  asked_at timestamptz NOT NULL DEFAULT now(),
  answer text CHECK (answer IN ('okay','ready','cant_find','more_time','merchandise_problem','unsafe')), answered_at timestamptz,
  UNIQUE (appointment_id, user_id, slot));
CREATE INDEX IF NOT EXISTS pickup_safety_checkins_open_idx ON public.pickup_safety_checkins(order_id, user_id) WHERE answer IS NULL;
CREATE TABLE IF NOT EXISTS public.order_pickup_cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid NOT NULL REFERENCES public.order_pickup_details(order_id) ON DELETE RESTRICT,
  appointment_id uuid, kind text NOT NULL CHECK (kind IN ('no_show_buyer','no_show_seller','rejection','safety')),
  reported_by uuid NOT NULL, against uuid, reason text, statement text,
  status text NOT NULL DEFAULT 'awaiting_response' CHECK (status IN ('awaiting_response','under_review','confirmed','dismissed')),
  respond_by timestamptz, response text, responded_at timestamptz, decided_by uuid, decided_at timestamptz, decision_reason text,
  created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS order_pickup_cases_order_idx ON public.order_pickup_cases(order_id);
CREATE INDEX IF NOT EXISTS order_pickup_cases_open_idx ON public.order_pickup_cases(status, created_at) WHERE status IN ('awaiting_response','under_review');
ALTER TABLE public.order_pickup_handoffs ADD COLUMN IF NOT EXISTS accepted_at timestamptz, ADD COLUMN IF NOT EXISTS code_expires_at timestamptz;

-- A seller's private pickup locations. Only the area label is ever shown publicly; the address and coordinates stay on the server.
CREATE TABLE IF NOT EXISTS public.pickup_places (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid NOT NULL, label text, address text NOT NULL, city text NOT NULL,
  state text NOT NULL, postal_code text NOT NULL, country text NOT NULL DEFAULT 'US', latitude double precision NOT NULL, longitude double precision NOT NULL,
  area_label text NOT NULL, active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS pickup_places_seller_idx ON public.pickup_places(seller_id) WHERE active;
-- How each listing can be received: shipping only (no row needed), pickup only, or both. Inventory stays the listing's own.
CREATE TABLE IF NOT EXISTS public.listing_pickup_options (
  listing_id uuid PRIMARY KEY, seller_id uuid NOT NULL, mode text NOT NULL CHECK (mode IN ('shipping','pickup','both')),
  place_id uuid REFERENCES public.pickup_places(id), updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (mode = 'shipping' OR place_id IS NOT NULL));
CREATE INDEX IF NOT EXISTS listing_pickup_options_place_idx ON public.listing_pickup_options(place_id) WHERE mode <> 'shipping';
-- The meeting place fixed for one order before payment, with the sales tax the tax service answered for that exact address.
-- It is a copy, so later edits to the seller's saved place can never change where this order is taxed or handed over.
CREATE TABLE IF NOT EXISTS public.order_pickup_places (
  order_id uuid PRIMARY KEY REFERENCES public.orders(id) ON DELETE RESTRICT, place_id uuid NOT NULL REFERENCES public.pickup_places(id), seller_id uuid NOT NULL,
  address text NOT NULL, city text NOT NULL, state text NOT NULL, postal_code text NOT NULL, country text NOT NULL,
  latitude double precision NOT NULL, longitude double precision NOT NULL,
  tax_cents bigint NOT NULL CHECK (tax_cents >= 0), tax_provider text NOT NULL CHECK (tax_provider IN ('stripe_tax')), tax_reference text NOT NULL,
  tax_jurisdiction text, locked_at timestamptz NOT NULL DEFAULT now());
-- One row per notice already sent, claimed before sending, so a scheduled run can repeat without sending anything twice.
CREATE TABLE IF NOT EXISTS public.pickup_notices_sent (key text PRIMARY KEY, order_id uuid NOT NULL, user_id uuid, kind text NOT NULL, sent_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS pickup_notices_sent_order_idx ON public.pickup_notices_sent(order_id);
-- Extra reschedules that authorized staff approved for a legitimate reason (the one free reschedule each stays as it is).
CREATE TABLE IF NOT EXISTS public.pickup_reschedule_grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid NOT NULL REFERENCES public.order_pickup_details(order_id) ON DELETE RESTRICT,
  user_id uuid NOT NULL, granted_by uuid NOT NULL, reason text NOT NULL, waive_notice boolean NOT NULL DEFAULT false,
  used_at timestamptz, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS pickup_reschedule_grants_open_idx ON public.pickup_reschedule_grants(order_id, user_id) WHERE used_at IS NULL;
-- Government ID standing for pickups. A valid check is reused; it stops counting when the document expires or a new check is required.
CREATE TABLE IF NOT EXISTS public.pickup_identity_status (
  user_id uuid PRIMARY KEY, verified_at timestamptz, document_expires_on date, provider text, reference text,
  reverify_reason text CHECK (reverify_reason IN ('revoked','fraud_suspected','identity_changed')), reverify_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS public.pickup_identity_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, user_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('verified','revoked','fraud_suspected','identity_changed')),
  actor uuid, note text, document_expires_on date, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS pickup_identity_events_user_idx ON public.pickup_identity_events(user_id, id);

CREATE TRIGGER pickup_identity_events_permanent BEFORE UPDATE OR DELETE ON public.pickup_identity_events FOR EACH ROW EXECUTE FUNCTION public.pickup_append_only();
CREATE TRIGGER compensation_ledger_permanent BEFORE UPDATE OR DELETE ON public.compensation_ledger FOR EACH ROW EXECUTE FUNCTION public.pickup_append_only();
CREATE TRIGGER verification_fund_ledger_permanent BEFORE UPDATE OR DELETE ON public.verification_fund_ledger FOR EACH ROW EXECUTE FUNCTION public.pickup_append_only();
CREATE TRIGGER order_pickup_events_permanent BEFORE UPDATE OR DELETE ON public.order_pickup_events FOR EACH ROW EXECUTE FUNCTION public.pickup_append_only();
CREATE TRIGGER seller_debt_recoveries_permanent BEFORE UPDATE OR DELETE ON public.seller_debt_recoveries FOR EACH ROW EXECUTE FUNCTION public.pickup_append_only();
CREATE TRIGGER pickup_penalty_collections_permanent BEFORE UPDATE OR DELETE ON public.pickup_penalty_collections FOR EACH ROW EXECUTE FUNCTION public.pickup_append_only();
CREATE TRIGGER pickup_protection_settings_history_permanent BEFORE UPDATE OR DELETE ON public.pickup_protection_settings_history FOR EACH ROW EXECUTE FUNCTION public.pickup_append_only();

CREATE OR REPLACE FUNCTION public.pickup_identity_valid(_user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = _user AND p.id_status = 'approved')
     AND NOT EXISTS (SELECT 1 FROM public.pickup_identity_status i WHERE i.user_id = _user
                     AND (i.reverify_reason IS NOT NULL OR i.document_expires_on < current_date)) $function$;
-- Why a member's ID does not count right now (NULL when it does), so the app can say exactly what is needed.
CREATE OR REPLACE FUNCTION public.pickup_identity_reason(_user uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT CASE
    WHEN NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = _user AND p.id_status = 'approved') THEN 'not_verified'
    ELSE (SELECT CASE WHEN i.reverify_reason IS NOT NULL THEN i.reverify_reason WHEN i.document_expires_on < current_date THEN 'expired' END
          FROM public.pickup_identity_status i WHERE i.user_id = _user) END $function$;
-- Recorded by trusted server code only after the identity provider reports a real pass. Clears any reverification requirement.
CREATE OR REPLACE FUNCTION public.pickup_identity_verified(_user uuid, _document_expires_on date, _provider text, _reference text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  IF _user IS NULL OR COALESCE(btrim(_provider),'') = '' OR COALESCE(btrim(_reference),'') = '' THEN RAISE EXCEPTION 'a provider result is required'; END IF;
  IF _document_expires_on IS NOT NULL AND _document_expires_on < current_date THEN RAISE EXCEPTION 'the document has expired'; END IF;
  INSERT INTO public.pickup_identity_status(user_id, verified_at, document_expires_on, provider, reference)
  VALUES (_user, now(), _document_expires_on, _provider, _reference)
  ON CONFLICT (user_id) DO UPDATE SET verified_at = now(), document_expires_on = EXCLUDED.document_expires_on, provider = EXCLUDED.provider,
    reference = EXCLUDED.reference, reverify_reason = NULL, reverify_at = NULL, updated_at = now();
  INSERT INTO public.pickup_identity_events(user_id, kind, note, document_expires_on) VALUES (_user, 'verified', _provider || ':' || _reference, _document_expires_on);
  RETURN jsonb_build_object('valid', public.pickup_identity_valid(_user));
END $function$;
-- A new ID check is required. Revocation and suspected fraud are staff decisions with a written reason; a change of
-- material identity details is reported by trusted server code. Open pickups cannot hand over until the member is verified again.
CREATE OR REPLACE FUNCTION public.pickup_require_reverification(_actor uuid, _user uuid, _kind text, _note text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  IF _user IS NULL OR _kind IS NULL OR _kind NOT IN ('revoked','fraud_suspected','identity_changed') THEN RAISE EXCEPTION 'unknown reason'; END IF;
  IF _kind <> 'identity_changed' THEN
    IF _actor IS NULL OR NOT (public.has_role(_actor,'owner') OR public.has_role(_actor,'admin')) THEN RAISE EXCEPTION 'only the Owner or an Admin can require a new ID check'; END IF;
    IF COALESCE(btrim(_note),'') = '' THEN RAISE EXCEPTION 'a reason is required'; END IF;
  END IF;
  INSERT INTO public.pickup_identity_status(user_id, reverify_reason, reverify_at) VALUES (_user, _kind, now())
  ON CONFLICT (user_id) DO UPDATE SET reverify_reason = EXCLUDED.reverify_reason, reverify_at = now(), updated_at = now();
  INSERT INTO public.pickup_identity_events(user_id, kind, actor, note) VALUES (_user, _kind, _actor, NULLIF(btrim(_note),''));
  PERFORM public.pickup_notify(_user, 'Please verify your ID again to keep using Local Pickup.', '/pickup');
  RETURN jsonb_build_object('valid', public.pickup_identity_valid(_user));
END $function$;
-- Which allowance a reschedule uses: NULL = the member's one free reschedule, otherwise the staff approval it consumes.
-- Refuses when the free one is gone and staff approved nothing, or when notice is short and staff did not waive it.
CREATE OR REPLACE FUNCTION public.pickup_reschedule_basis(_order_id uuid, _user uuid, _is_buyer boolean, _confirmed_start timestamptz) RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE s public.pickup_protection_settings%ROWTYPE; d public.order_pickup_details%ROWTYPE; g public.pickup_reschedule_grants%ROWTYPE; _used integer; _short boolean;
BEGIN
  SELECT * INTO s FROM public.pickup_protection_settings;
  SELECT * INTO d FROM public.order_pickup_details WHERE order_id = _order_id;
  _used := CASE WHEN _is_buyer THEN d.buyer_reschedules ELSE d.seller_reschedules END;
  _short := _confirmed_start - now() < make_interval(hours => s.reschedule_notice_hours);
  SELECT * INTO g FROM public.pickup_reschedule_grants WHERE order_id = _order_id AND user_id = _user AND used_at IS NULL
    ORDER BY (waive_notice = _short) DESC, created_at, id LIMIT 1;
  IF _used >= 1 AND g.id IS NULL THEN RAISE EXCEPTION 'the free reschedule was already used'; END IF;
  IF _short AND NOT COALESCE(g.waive_notice, false) THEN RAISE EXCEPTION 'a reschedule needs at least % hours notice', s.reschedule_notice_hours; END IF;
  IF _used >= 1 OR _short THEN RETURN g.id; END IF;
  RETURN NULL;
END $function$;
-- Authorized staff approve one more reschedule for one person on one pickup, with a written reason. The deadline still applies.
CREATE OR REPLACE FUNCTION public.pickup_grant_reschedule(_actor uuid, _order_id uuid, _user uuid, _reason text, _waive_notice boolean DEFAULT false)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE o public.orders%ROWTYPE; d public.order_pickup_details%ROWTYPE; h public.order_pickup_handoffs%ROWTYPE; _id uuid;
BEGIN
  IF _actor IS NULL OR NOT (public.has_role(_actor,'owner') OR public.has_role(_actor,'admin')) THEN RAISE EXCEPTION 'only the Owner or an Admin can approve another reschedule'; END IF;
  IF COALESCE(btrim(_reason),'') = '' THEN RAISE EXCEPTION 'a reason is required'; END IF;
  SELECT * INTO o FROM public.orders WHERE id = _order_id;
  IF NOT FOUND OR _user IS NULL OR _user NOT IN (o.buyer_id, o.seller_id) THEN RAISE EXCEPTION 'order not found'; END IF;
  IF _actor = _user THEN RAISE EXCEPTION 'staff cannot approve their own reschedule'; END IF;
  SELECT * INTO d FROM public.order_pickup_details WHERE order_id = _order_id FOR UPDATE;
  SELECT * INTO h FROM public.order_pickup_handoffs WHERE order_id = _order_id;
  IF d.order_id IS NULL OR d.cancelled_at IS NOT NULL OR h.picked_up_at IS NOT NULL THEN RAISE EXCEPTION 'pickup is not open'; END IF;
  IF EXISTS (SELECT 1 FROM public.pickup_reschedule_grants WHERE order_id = _order_id AND user_id = _user AND used_at IS NULL) THEN
    RAISE EXCEPTION 'an approved reschedule is already waiting to be used'; END IF;
  INSERT INTO public.pickup_reschedule_grants(order_id, user_id, granted_by, reason, waive_notice)
  VALUES (_order_id, _user, _actor, btrim(_reason), COALESCE(_waive_notice,false)) RETURNING id INTO _id;
  PERFORM public.pickup_notify(_user, 'PullBid Live approved one more reschedule for your pickup.', '/pickup');
  RETURN _id;
END $function$;
CREATE OR REPLACE FUNCTION public.pickup_arrived(_appointment uuid, _user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT COALESCE((SELECT e.kind = 'arrival' FROM public.order_pickup_events e
    WHERE e.appointment_id = _appointment AND e.user_id = _user AND e.kind IN ('arrival','departure') ORDER BY e.id DESC LIMIT 1), false) $function$;
CREATE OR REPLACE FUNCTION public.pickup_live_checked(_appointment uuid, _user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT EXISTS (SELECT 1 FROM public.order_pickup_events e WHERE e.appointment_id = _appointment AND e.user_id = _user AND e.kind = 'liveness') $function$;
-- Seller saves or edits one of their own pickup locations (United States only: that is where pickup sales tax can be worked out).
CREATE OR REPLACE FUNCTION public.pickup_place_save(_seller uuid, _id uuid, _label text, _address text, _city text, _state text, _postal_code text, _country text,
  _lat double precision, _lng double precision, _area_label text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE _out uuid;
BEGIN
  IF _seller IS NULL THEN RAISE EXCEPTION 'a seller is required'; END IF;
  IF COALESCE(btrim(_address),'') = '' OR COALESCE(btrim(_city),'') = '' OR COALESCE(btrim(_area_label),'') = '' THEN RAISE EXCEPTION 'the address, city and public area are required'; END IF;
  IF upper(COALESCE(btrim(_country),'')) <> 'US' THEN RAISE EXCEPTION 'local pickup is available in the United States only'; END IF;
  IF COALESCE(btrim(_state),'') !~ '^[A-Za-z]{2}$' OR COALESCE(btrim(_postal_code),'') !~ '^[0-9]{5}(-[0-9]{4})?$' THEN RAISE EXCEPTION 'a two-letter state and a ZIP code are required'; END IF;
  IF _lat IS NULL OR _lng IS NULL OR _lat NOT BETWEEN -90 AND 90 OR _lng NOT BETWEEN -180 AND 180 THEN RAISE EXCEPTION 'the map position is required'; END IF;
  IF position(lower(btrim(_address)) IN lower(_area_label)) > 0 THEN RAISE EXCEPTION 'the public area must not contain the address'; END IF;
  IF _id IS NULL THEN
    INSERT INTO public.pickup_places(seller_id, label, address, city, state, postal_code, country, latitude, longitude, area_label)
    VALUES (_seller, NULLIF(btrim(_label),''), btrim(_address), btrim(_city), upper(btrim(_state)), btrim(_postal_code), 'US', _lat, _lng, btrim(_area_label)) RETURNING id INTO _out;
  ELSE
    UPDATE public.pickup_places SET label = NULLIF(btrim(_label),''), address = btrim(_address), city = btrim(_city), state = upper(btrim(_state)),
      postal_code = btrim(_postal_code), latitude = _lat, longitude = _lng, area_label = btrim(_area_label), updated_at = now()
    WHERE id = _id AND seller_id = _seller AND active RETURNING id INTO _out;
    IF _out IS NULL THEN RAISE EXCEPTION 'place not found'; END IF;
  END IF;
  RETURN _out;
END $function$;
-- Removing a place takes pickup off the listings that used it; orders already fixed to it keep their own copy.
CREATE OR REPLACE FUNCTION public.pickup_place_archive(_seller uuid, _id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE _n integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.pickup_places WHERE id = _id AND seller_id = _seller AND active) THEN RAISE EXCEPTION 'place not found'; END IF;
  IF EXISTS (SELECT 1 FROM public.listing_pickup_options WHERE place_id = _id AND mode = 'pickup') THEN
    RAISE EXCEPTION 'pickup-only listings still use this place: move or end them first'; END IF;
  UPDATE public.pickup_places SET active = false, updated_at = now() WHERE id = _id;
  UPDATE public.listing_pickup_options SET mode = 'shipping', place_id = NULL, updated_at = now() WHERE place_id = _id AND mode = 'both';
  GET DIAGNOSTICS _n = ROW_COUNT;
  RETURN jsonb_build_object('listings_changed', _n);
END $function$;
-- Seller chooses how one of their own listings can be received. Refused while the programme is off or the seller cannot use pickup.
CREATE OR REPLACE FUNCTION public.pickup_listing_set(_seller uuid, _listing_id uuid, _mode text, _place_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  IF _mode IS NULL OR _mode NOT IN ('shipping','pickup','both') THEN RAISE EXCEPTION 'choose shipping, pickup or both'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.listings l WHERE l.id = _listing_id AND l.seller_id = _seller) THEN RAISE EXCEPTION 'listing not found'; END IF;
  IF _mode = 'shipping' THEN
    DELETE FROM public.listing_pickup_options WHERE listing_id = _listing_id;
    RETURN jsonb_build_object('mode', 'shipping');
  END IF;
  IF NOT public.pickup_programme_enabled() THEN RAISE EXCEPTION 'local pickup protection is switched off'; END IF;
  IF NOT public.pickup_identity_valid(_seller) THEN RAISE EXCEPTION 'identity verification is required'; END IF;
  IF public.pickup_suspended(_seller) THEN RAISE EXCEPTION 'local pickup is suspended on this account'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.pickup_places p WHERE p.id = _place_id AND p.seller_id = _seller AND p.active) THEN RAISE EXCEPTION 'choose one of your pickup places'; END IF;
  INSERT INTO public.listing_pickup_options(listing_id, seller_id, mode, place_id) VALUES (_listing_id, _seller, _mode, _place_id)
  ON CONFLICT (listing_id) DO UPDATE SET mode = EXCLUDED.mode, place_id = EXCLUDED.place_id, seller_id = EXCLUDED.seller_id, updated_at = now();
  RETURN jsonb_build_object('mode', _mode);
END $function$;
-- What a shopper may know about a listing's pickup: the mode and the public area. Never the address or the map position.
CREATE OR REPLACE FUNCTION public.pickup_listing_public(_listing_ids uuid[])
RETURNS TABLE(listing_id uuid, mode text, area_label text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT o.listing_id, o.mode, p.area_label FROM public.listing_pickup_options o JOIN public.pickup_places p ON p.id = o.place_id AND p.active
  WHERE o.listing_id = ANY(_listing_ids) AND o.mode <> 'shipping' AND public.pickup_programme_enabled()
    AND public.pickup_identity_valid(o.seller_id) AND NOT public.pickup_suspended(o.seller_id) $function$;
-- Explore Nearby: listings with pickup within a distance of a point. Distance is rounded up to whole miles so a place cannot be pinpointed.
-- City and ZIP search for Explore Nearby. Public reference data only (U.S. Census Bureau Gazetteer, public domain):
-- the centre of each ZIP code area and each city or town. Loaded by load-areas.sh; holds nothing about any member.
CREATE TABLE IF NOT EXISTS public.pickup_area_lookup (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, kind text NOT NULL CHECK (kind IN ('zip','city')),
  code text, name text NOT NULL, state text, latitude double precision NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude double precision NOT NULL CHECK (longitude BETWEEN -180 AND 180), search_key text NOT NULL,
  weight bigint NOT NULL DEFAULT 0, -- land area, used only to list the larger of two same-named places first
  CHECK ((kind = 'zip' AND code ~ '^[0-9]{5}$') OR (kind = 'city' AND state ~ '^[A-Z]{2}$')));
CREATE INDEX IF NOT EXISTS pickup_area_lookup_key_idx ON public.pickup_area_lookup (kind, search_key text_pattern_ops);
-- Up to eight matching areas for what the shopper typed: a ZIP code (or its first digits), or a city with an optional state ("Buffalo", "Buffalo, NY").
CREATE OR REPLACE FUNCTION public.pickup_area_find(_query text)
RETURNS TABLE(label text, latitude double precision, longitude double precision) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE q text := lower(btrim(regexp_replace(COALESCE(_query,''), '\s+', ' ', 'g'))); _city text; _state text;
BEGIN
  IF length(q) < 2 OR length(q) > 80 THEN RETURN; END IF;
  IF q ~ '^[0-9]{3,5}' THEN
    RETURN QUERY SELECT 'ZIP ' || a.code, a.latitude, a.longitude FROM public.pickup_area_lookup a
      WHERE a.kind = 'zip' AND a.search_key LIKE left(q, 5) || '%' ORDER BY a.search_key LIMIT 8;
    RETURN;
  END IF;
  IF q ~ ',' THEN _city := btrim(split_part(q, ',', 1)); _state := upper(btrim(split_part(q, ',', 2)));
  ELSIF q ~ ' [a-z]{2}$' AND EXISTS (SELECT 1 FROM public.pickup_area_lookup a WHERE a.kind = 'city' AND a.state = upper(right(q, 2)) AND a.search_key LIKE replace(replace(left(q, length(q) - 3), '%', ''), '_', '') || '%') THEN
    _city := left(q, length(q) - 3); _state := upper(right(q, 2));
  ELSE _city := q; _state := ''; END IF;
  _city := replace(replace(_city, '%', ''), '_', '');
  IF length(_city) < 2 THEN RETURN; END IF;
  RETURN QUERY SELECT a.name || ', ' || a.state, a.latitude, a.longitude FROM public.pickup_area_lookup a
    WHERE a.kind = 'city' AND a.search_key LIKE _city || '%' AND (_state = '' OR a.state LIKE _state || '%')
    ORDER BY (a.search_key = _city) DESC, a.weight DESC, length(a.search_key), a.state, a.id LIMIT 8;
END $function$;
CREATE OR REPLACE FUNCTION public.pickup_nearby(_lat double precision, _lng double precision, _radius_miles integer, _limit integer DEFAULT 24, _offset integer DEFAULT 0)
RETURNS TABLE(listing_id uuid, mode text, area_label text, distance_miles integer) LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT x.listing_id, x.mode, x.area_label, GREATEST(1, ceil(x.ft / 5280.0))::integer FROM (
    SELECT o.listing_id, o.mode, p.area_label, public.pickup_distance_ft(_lat, _lng, p.latitude, p.longitude) ft
    FROM public.listing_pickup_options o JOIN public.pickup_places p ON p.id = o.place_id AND p.active
    WHERE o.mode <> 'shipping' AND public.pickup_programme_enabled() AND _lat IS NOT NULL AND _lng IS NOT NULL
      AND public.pickup_identity_valid(o.seller_id) AND NOT public.pickup_suspended(o.seller_id)) x
  WHERE x.ft <= LEAST(GREATEST(COALESCE(_radius_miles, 25), 1), 100) * 5280.0
  ORDER BY ceil(x.ft / 5280.0), x.listing_id LIMIT LEAST(GREATEST(COALESCE(_limit, 24), 1), 60) OFFSET GREATEST(COALESCE(_offset, 0), 0) $function$;
-- The address the server must send to the tax service for a listing's pickup, for trusted checkout code only. Never returned to a browser.
CREATE OR REPLACE FUNCTION public.pickup_listing_tax_place(_listing_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT jsonb_build_object('place_id', p.id, 'address', p.address, 'city', p.city, 'state', p.state, 'postal_code', p.postal_code, 'country', p.country)
  FROM public.listing_pickup_options o JOIN public.pickup_places p ON p.id = o.place_id AND p.active WHERE o.listing_id = _listing_id AND o.mode <> 'shipping' $function$;
-- Trusted checkout code fixes the meeting place and the tax answered for that exact address BEFORE payment.
-- Only the tax service's own answer is accepted (never a state or ZIP estimate). Once the order is paid the place cannot change.
CREATE OR REPLACE FUNCTION public.pickup_lock_place(_order_id uuid, _place_id uuid, _tax_cents bigint, _tax_provider text, _tax_reference text, _tax_jurisdiction text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE o public.orders%ROWTYPE; p public.pickup_places%ROWTYPE; x public.order_pickup_places%ROWTYPE;
BEGIN
  IF NOT public.pickup_programme_enabled() THEN RAISE EXCEPTION 'local pickup protection is switched off'; END IF;
  SELECT * INTO o FROM public.orders WHERE id = _order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'order not found'; END IF;
  IF _tax_provider IS DISTINCT FROM 'stripe_tax' OR COALESCE(btrim(_tax_reference),'') = '' OR COALESCE(_tax_cents,-1) < 0 THEN
    RAISE EXCEPTION 'pickup sales tax must come from the tax service for the exact address'; END IF;
  SELECT * INTO p FROM public.pickup_places WHERE id = _place_id AND seller_id = o.seller_id AND active;
  IF NOT FOUND THEN RAISE EXCEPTION 'the pickup place does not belong to this seller'; END IF;
  SELECT * INTO x FROM public.order_pickup_places WHERE order_id = _order_id;
  IF FOUND THEN
    IF x.place_id = _place_id AND x.tax_cents = _tax_cents AND x.tax_reference = _tax_reference THEN RETURN jsonb_build_object('already', true); END IF;
    IF o.payment_status = 'paid' OR EXISTS (SELECT 1 FROM public.order_pickup_details WHERE order_id = _order_id) THEN
      RAISE EXCEPTION 'the meeting place was fixed when the order was paid'; END IF;
    DELETE FROM public.order_pickup_places WHERE order_id = _order_id;
  END IF;
  INSERT INTO public.order_pickup_places(order_id, place_id, seller_id, address, city, state, postal_code, country, latitude, longitude, tax_cents, tax_provider, tax_reference, tax_jurisdiction)
  VALUES (_order_id, p.id, p.seller_id, p.address, p.city, p.state, p.postal_code, p.country, p.latitude, p.longitude, _tax_cents, _tax_provider, _tax_reference, NULLIF(btrim(_tax_jurisdiction),''));
  RETURN jsonb_build_object('already', false);
END $function$;

CREATE OR REPLACE FUNCTION public.pickup_window_close(_appointment public.order_pickup_appointments) RETURNS timestamptz
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT _appointment.starts_at + make_interval(mins => s.grace_minutes + CASE WHEN _appointment.coordination_extended_at IS NOT NULL THEN s.coordination_minutes ELSE 0 END)
  FROM public.pickup_protection_settings s $function$;

-- Called by trusted checkout code once a pickup order is paid. Identity must already be valid for both people.
CREATE OR REPLACE FUNCTION public.pickup_begin(_order_id uuid, _merchandise_cents bigint, _fee_cents bigint, _policy_version text, _accepted_at timestamptz)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE o public.orders%ROWTYPE; s public.pickup_protection_settings%ROWTYPE; _n integer;
BEGIN
  SELECT * INTO s FROM public.pickup_protection_settings;
  IF NOT s.enabled THEN RAISE EXCEPTION 'local pickup protection is switched off'; END IF;
  SELECT * INTO o FROM public.orders WHERE id = _order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'order not found'; END IF;
  IF o.payment_status <> 'paid' THEN RAISE EXCEPTION 'order is not paid'; END IF;
  IF COALESCE(_merchandise_cents,-1) < 0 OR COALESCE(_fee_cents,-1) < 0 OR _fee_cents > public.pickup_protection_fee_cents(_merchandise_cents) THEN
    RAISE EXCEPTION 'protection fee does not match the approved rate'; END IF;
  IF COALESCE(btrim(_policy_version),'') = '' OR _accepted_at IS NULL THEN RAISE EXCEPTION 'the pickup policy was not accepted'; END IF;
  IF NOT public.pickup_identity_valid(o.buyer_id) OR NOT public.pickup_identity_valid(o.seller_id) THEN RAISE EXCEPTION 'identity verification is required'; END IF;
  IF public.pickup_suspended(o.buyer_id) OR public.pickup_suspended(o.seller_id) THEN RAISE EXCEPTION 'local pickup is suspended for a participant'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.order_pickup_places WHERE order_id = o.id) THEN RAISE EXCEPTION 'the pickup place and its sales tax were not fixed before payment'; END IF;
  PERFORM public.register_pickup_order(o.id);
  INSERT INTO public.order_pickup_details(order_id, merchandise_cents, protection_fee_cents, policy_version, policy_accepted_at, deadline_at, max_deadline_at)
  VALUES (o.id, _merchandise_cents, _fee_cents, _policy_version, _accepted_at, now() + make_interval(days => s.schedule_days), now() + make_interval(days => s.max_extension_days))
  ON CONFLICT (order_id) DO NOTHING;
  GET DIAGNOSTICS _n = ROW_COUNT;
  IF _n > 0 THEN PERFORM public.verification_fund_add('pickup_protection_fee', _fee_cents, o.id, o.buyer_id, 'ppf:' || o.id::text); END IF;
  RETURN jsonb_build_object('already', _n = 0);
END $function$;

-- Both people agreeing moves the last possible day from 7 to 14 days after payment.
CREATE OR REPLACE FUNCTION public.pickup_agree_extension(_order_id uuid, _user uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE o public.orders%ROWTYPE; d public.order_pickup_details%ROWTYPE;
BEGIN
  SELECT * INTO o FROM public.orders WHERE id = _order_id;
  IF NOT FOUND OR _user IS NULL OR _user NOT IN (o.buyer_id, o.seller_id) THEN RAISE EXCEPTION 'order not found'; END IF;
  SELECT * INTO d FROM public.order_pickup_details WHERE order_id = _order_id FOR UPDATE;
  IF NOT FOUND OR d.cancelled_at IS NOT NULL THEN RAISE EXCEPTION 'pickup is not open'; END IF;
  IF _user = o.buyer_id THEN UPDATE public.order_pickup_details SET buyer_extension_at = COALESCE(buyer_extension_at, now()) WHERE order_id = _order_id;
  ELSE UPDATE public.order_pickup_details SET seller_extension_at = COALESCE(seller_extension_at, now()) WHERE order_id = _order_id; END IF;
  INSERT INTO public.order_pickup_events(order_id, user_id, kind) VALUES (_order_id, _user, 'extension');
  SELECT * INTO d FROM public.order_pickup_details WHERE order_id = _order_id;
  RETURN jsonb_build_object('extended', d.buyer_extension_at IS NOT NULL AND d.seller_extension_at IS NOT NULL);
END $function$;

CREATE OR REPLACE FUNCTION public.pickup_propose_appointment(_order_id uuid, _user uuid, _starts_at timestamptz, _lat double precision DEFAULT NULL, _lng double precision DEFAULT NULL, _address text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE o public.orders%ROWTYPE; d public.order_pickup_details%ROWTYPE; h public.order_pickup_handoffs%ROWTYPE; c public.order_pickup_appointments%ROWTYPE;
  s public.pickup_protection_settings%ROWTYPE; _last timestamptz; _id uuid; x public.order_pickup_places%ROWTYPE;
BEGIN
  SELECT * INTO s FROM public.pickup_protection_settings;
  SELECT * INTO o FROM public.orders WHERE id = _order_id;
  IF NOT FOUND OR _user IS NULL OR _user NOT IN (o.buyer_id, o.seller_id) THEN RAISE EXCEPTION 'order not found'; END IF;
  SELECT * INTO d FROM public.order_pickup_details WHERE order_id = _order_id FOR UPDATE;
  IF NOT FOUND OR d.cancelled_at IS NOT NULL THEN RAISE EXCEPTION 'pickup is not open'; END IF;
  SELECT * INTO h FROM public.order_pickup_handoffs WHERE order_id = _order_id;
  IF h.picked_up_at IS NOT NULL THEN RAISE EXCEPTION 'pickup is already complete'; END IF;
  IF d.hold_reason IS NOT NULL THEN RAISE EXCEPTION 'pickup is paused for review'; END IF;
  IF public.pickup_suspended(_user) THEN RAISE EXCEPTION 'local pickup is suspended on this account'; END IF;
  _last := CASE WHEN d.buyer_extension_at IS NOT NULL AND d.seller_extension_at IS NOT NULL THEN d.max_deadline_at ELSE d.deadline_at END;
  IF _starts_at IS NULL OR _starts_at <= now() THEN RAISE EXCEPTION 'choose a time in the future'; END IF;
  IF _starts_at > _last THEN RAISE EXCEPTION 'the pickup must happen before the deadline'; END IF;
  IF _user = o.buyer_id AND (_lat IS NOT NULL OR _lng IS NOT NULL OR _address IS NOT NULL) THEN RAISE EXCEPTION 'only the seller sets the meeting place'; END IF;
  -- The meeting place is the one fixed (and taxed) before payment. A seller who names another place is refused.
  SELECT * INTO x FROM public.order_pickup_places WHERE order_id = _order_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'the meeting place is missing'; END IF;
  IF _lat IS NOT NULL AND _lng IS NOT NULL AND public.pickup_distance_ft(_lat, _lng, x.latitude, x.longitude) > 100 THEN
    RAISE EXCEPTION 'the meeting place was fixed when the order was paid'; END IF;
  IF _user = o.seller_id THEN _lat := x.latitude; _lng := x.longitude; _address := x.address || ', ' || x.city || ' ' || x.state || ' ' || x.postal_code; END IF;
  SELECT * INTO c FROM public.order_pickup_appointments WHERE order_id = _order_id AND status = 'confirmed';
  IF FOUND THEN
    PERFORM public.pickup_reschedule_basis(_order_id, _user, _user = o.buyer_id, c.starts_at);
  END IF;
  UPDATE public.order_pickup_appointments SET status = 'superseded' WHERE order_id = _order_id AND status = 'proposed';
  INSERT INTO public.order_pickup_appointments(order_id, proposed_by, starts_at, latitude, longitude, address)
  VALUES (_order_id, _user, _starts_at, _lat, _lng, NULLIF(btrim(_address),'')) RETURNING id INTO _id;
  PERFORM public.pickup_notify(CASE WHEN _user = o.buyer_id THEN o.seller_id ELSE o.buyer_id END, 'A pickup time was proposed for "' || COALESCE(o.title,'item') || '". Please answer.', '/pickup');
  RETURN _id;
END $function$;

CREATE OR REPLACE FUNCTION public.pickup_answer_appointment(_appointment uuid, _user uuid, _accept boolean, _lat double precision DEFAULT NULL, _lng double precision DEFAULT NULL, _address text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE a public.order_pickup_appointments%ROWTYPE; o public.orders%ROWTYPE; d public.order_pickup_details%ROWTYPE; c public.order_pickup_appointments%ROWTYPE;
  s public.pickup_protection_settings%ROWTYPE; _g uuid; x public.order_pickup_places%ROWTYPE;
BEGIN
  SELECT * INTO s FROM public.pickup_protection_settings;
  SELECT * INTO a FROM public.order_pickup_appointments WHERE id = _appointment;
  IF NOT FOUND THEN RAISE EXCEPTION 'appointment not found'; END IF;
  SELECT * INTO o FROM public.orders WHERE id = a.order_id;
  IF _user IS NULL OR _user NOT IN (o.buyer_id, o.seller_id) OR _user = a.proposed_by THEN RAISE EXCEPTION 'appointment not found'; END IF;
  SELECT * INTO d FROM public.order_pickup_details WHERE order_id = a.order_id FOR UPDATE;
  SELECT * INTO a FROM public.order_pickup_appointments WHERE id = _appointment FOR UPDATE;
  IF a.status <> 'proposed' THEN RAISE EXCEPTION 'this proposal is no longer open'; END IF;
  IF d.cancelled_at IS NOT NULL OR d.hold_reason IS NOT NULL THEN RAISE EXCEPTION 'pickup is paused for review'; END IF;
  IF NOT _accept THEN
    UPDATE public.order_pickup_appointments SET status = 'declined' WHERE id = _appointment;
    PERFORM public.pickup_notify(a.proposed_by, 'Your proposed pickup time was declined. Propose another time.', '/pickup');
    RETURN jsonb_build_object('confirmed', false);
  END IF;
  IF a.starts_at <= now() THEN RAISE EXCEPTION 'that time has passed'; END IF;
  SELECT * INTO x FROM public.order_pickup_places WHERE order_id = a.order_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'the meeting place is missing'; END IF;
  IF _user = o.buyer_id AND (_lat IS NOT NULL OR _lng IS NOT NULL OR _address IS NOT NULL) THEN RAISE EXCEPTION 'only the seller sets the meeting place'; END IF;
  IF _lat IS NOT NULL AND _lng IS NOT NULL AND public.pickup_distance_ft(_lat, _lng, x.latitude, x.longitude) > 100 THEN
    RAISE EXCEPTION 'the meeting place was fixed when the order was paid'; END IF;
  UPDATE public.order_pickup_appointments SET latitude = x.latitude, longitude = x.longitude,
    address = x.address || ', ' || x.city || ' ' || x.state || ' ' || x.postal_code WHERE id = _appointment;
  SELECT * INTO c FROM public.order_pickup_appointments WHERE order_id = a.order_id AND status = 'confirmed' FOR UPDATE;
  IF FOUND THEN
    _g := public.pickup_reschedule_basis(a.order_id, a.proposed_by, a.proposed_by = o.buyer_id, c.starts_at);
    UPDATE public.order_pickup_appointments SET status = 'superseded' WHERE id = c.id;
    IF _g IS NOT NULL THEN UPDATE public.pickup_reschedule_grants SET used_at = now() WHERE id = _g;
    ELSIF a.proposed_by = o.buyer_id THEN UPDATE public.order_pickup_details SET buyer_reschedules = buyer_reschedules + 1 WHERE order_id = a.order_id;
    ELSE UPDATE public.order_pickup_details SET seller_reschedules = seller_reschedules + 1 WHERE order_id = a.order_id; END IF;
    UPDATE public.order_pickup_handoffs SET accepted_at = NULL, code_expires_at = NULL WHERE order_id = a.order_id;
  END IF;
  UPDATE public.order_pickup_appointments SET status = 'confirmed', confirmed_at = now() WHERE id = _appointment;
  PERFORM public.pickup_notify(a.proposed_by, 'Your pickup time for "' || COALESCE(o.title,'item') || '" is confirmed.', '/pickup');
  RETURN jsonb_build_object('confirmed', true);
END $function$;

-- Recorded by trusted server code only after the identity provider reports a real liveness pass for this appointment.
CREATE OR REPLACE FUNCTION public.pickup_record_liveness(_order_id uuid, _user uuid, _provider text, _reference text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE o public.orders%ROWTYPE; a public.order_pickup_appointments%ROWTYPE;
BEGIN
  SELECT * INTO o FROM public.orders WHERE id = _order_id;
  IF NOT FOUND OR _user IS NULL OR _user NOT IN (o.buyer_id, o.seller_id) THEN RAISE EXCEPTION 'order not found'; END IF;
  IF COALESCE(btrim(_provider),'') = '' OR COALESCE(btrim(_reference),'') = '' THEN RAISE EXCEPTION 'a provider result is required'; END IF;
  IF NOT public.pickup_identity_valid(_user) THEN RAISE EXCEPTION 'identity verification is required'; END IF;
  SELECT * INTO a FROM public.order_pickup_appointments WHERE order_id = _order_id AND status = 'confirmed';
  IF NOT FOUND THEN RAISE EXCEPTION 'no confirmed appointment'; END IF;
  IF NOT public.pickup_live_checked(a.id, _user) THEN
    INSERT INTO public.order_pickup_events(order_id, appointment_id, user_id, kind, details)
    VALUES (_order_id, a.id, _user, 'liveness', jsonb_build_object('provider', _provider, 'reference', _reference));
  END IF;
  RETURN jsonb_build_object('ok', true);
END $function$;

-- The exact meeting place: only to the two participants, only from 10 minutes before a confirmed appointment,
-- only after both passed this appointment's liveness check, and never after completion, cancellation, a hold or expiry.
CREATE OR REPLACE FUNCTION public.pickup_meeting_address(_order_id uuid, _user uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE o public.orders%ROWTYPE; d public.order_pickup_details%ROWTYPE; h public.order_pickup_handoffs%ROWTYPE; a public.order_pickup_appointments%ROWTYPE;
  s public.pickup_protection_settings%ROWTYPE; _why text;
BEGIN
  SELECT * INTO s FROM public.pickup_protection_settings;
  SELECT * INTO o FROM public.orders WHERE id = _order_id;
  IF NOT FOUND OR _user IS NULL OR _user NOT IN (o.buyer_id, o.seller_id) THEN RAISE EXCEPTION 'order not found'; END IF;
  SELECT * INTO d FROM public.order_pickup_details WHERE order_id = _order_id;
  SELECT * INTO h FROM public.order_pickup_handoffs WHERE order_id = _order_id;
  SELECT * INTO a FROM public.order_pickup_appointments WHERE order_id = _order_id AND status = 'confirmed';
  _why := CASE
    WHEN d.order_id IS NULL OR d.cancelled_at IS NOT NULL THEN 'closed'
    WHEN h.picked_up_at IS NOT NULL THEN 'completed'
    WHEN d.hold_reason IS NOT NULL THEN 'paused'
    WHEN a.id IS NULL THEN 'no_appointment'
    WHEN NOT (public.pickup_identity_valid(o.buyer_id) AND public.pickup_identity_valid(o.seller_id)) THEN 'identity_required'
    WHEN NOT (public.pickup_live_checked(a.id, o.buyer_id) AND public.pickup_live_checked(a.id, o.seller_id)) THEN 'liveness_required'
    WHEN now() < a.starts_at - make_interval(mins => s.address_release_minutes) THEN 'too_early'
    WHEN now() > public.pickup_window_close(a) AND NOT public.pickup_arrived(a.id, _user) THEN 'expired'
  END;
  IF _why IS NOT NULL THEN RETURN jsonb_build_object('available', false, 'reason', _why); END IF;
  INSERT INTO public.order_pickup_events(order_id, appointment_id, user_id, kind) VALUES (_order_id, a.id, _user, 'address_view');
  RETURN jsonb_build_object('available', true, 'address', a.address, 'latitude', a.latitude, 'longitude', a.longitude, 'starts_at', a.starts_at);
END $function$;

-- "I've arrived", by button or by the phone app's geofence. A refused reading is recorded and explained, never punished.
CREATE OR REPLACE FUNCTION public.pickup_check_in(_order_id uuid, _user uuid, _lat double precision, _lng double precision, _accuracy_m numeric, _reading_at timestamptz)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE o public.orders%ROWTYPE; d public.order_pickup_details%ROWTYPE; h public.order_pickup_handoffs%ROWTYPE; a public.order_pickup_appointments%ROWTYPE;
  s public.pickup_protection_settings%ROWTYPE; _dist double precision; _why text;
BEGIN
  SELECT * INTO s FROM public.pickup_protection_settings;
  SELECT * INTO o FROM public.orders WHERE id = _order_id;
  IF NOT FOUND OR _user IS NULL OR _user NOT IN (o.buyer_id, o.seller_id) THEN RAISE EXCEPTION 'order not found'; END IF;
  SELECT * INTO d FROM public.order_pickup_details WHERE order_id = _order_id;
  SELECT * INTO h FROM public.order_pickup_handoffs WHERE order_id = _order_id;
  IF d.order_id IS NULL OR d.cancelled_at IS NOT NULL OR h.picked_up_at IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'closed', 'monitoring', false); END IF;
  IF d.hold_reason IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'paused', 'monitoring', false); END IF;
  SELECT * INTO a FROM public.order_pickup_appointments WHERE order_id = _order_id AND status = 'confirmed';
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'no_appointment', 'monitoring', false); END IF;
  IF _lat IS NOT NULL AND _lng IS NOT NULL THEN _dist := public.pickup_distance_ft(_lat, _lng, a.latitude, a.longitude); END IF;
  _why := CASE
    WHEN now() < a.starts_at - make_interval(mins => s.early_checkin_minutes) THEN 'too_early'
    WHEN now() > public.pickup_window_close(a) AND NOT public.pickup_arrived(a.id, _user) THEN 'window_closed'
    WHEN _dist IS NULL OR _accuracy_m IS NULL OR _accuracy_m > s.max_accuracy_m THEN 'inaccurate'
    WHEN _reading_at IS NULL OR _reading_at < now() - make_interval(secs => s.max_reading_age_s) OR _reading_at > now() + interval '10 seconds' THEN 'stale'
    WHEN _dist > s.arrival_radius_ft THEN 'too_far'
  END;
  IF _why IS NOT NULL THEN
    INSERT INTO public.order_pickup_events(order_id, appointment_id, user_id, kind, latitude, longitude, accuracy_m, distance_ft, details)
    VALUES (_order_id, a.id, _user, 'arrival_refused', _lat, _lng, _accuracy_m, _dist, jsonb_build_object('reason', _why));
    RETURN jsonb_build_object('ok', false, 'reason', _why, 'monitoring', true);
  END IF;
  IF NOT public.pickup_arrived(a.id, _user) THEN
    INSERT INTO public.order_pickup_events(order_id, appointment_id, user_id, kind, latitude, longitude, accuracy_m, distance_ft)
    VALUES (_order_id, a.id, _user, 'arrival', _lat, _lng, _accuracy_m, _dist);
    PERFORM public.pickup_notify(CASE WHEN _user = o.buyer_id THEN o.seller_id ELSE o.buyer_id END, 'The other person has arrived for your pickup.', '/pickup');
  END IF;
  RETURN jsonb_build_object('ok', true, 'distance_ft', round(_dist::numeric), 'monitoring', true);
END $function$;

-- Later location readings. Leaving the area asks for a safety check and a new check-in; it is never a penalty.
CREATE OR REPLACE FUNCTION public.pickup_location_update(_order_id uuid, _user uuid, _lat double precision, _lng double precision, _accuracy_m numeric, _reading_at timestamptz)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE o public.orders%ROWTYPE; d public.order_pickup_details%ROWTYPE; h public.order_pickup_handoffs%ROWTYPE; a public.order_pickup_appointments%ROWTYPE;
  s public.pickup_protection_settings%ROWTYPE; _dist double precision;
BEGIN
  SELECT * INTO s FROM public.pickup_protection_settings;
  SELECT * INTO o FROM public.orders WHERE id = _order_id;
  IF NOT FOUND OR _user IS NULL OR _user NOT IN (o.buyer_id, o.seller_id) THEN RAISE EXCEPTION 'order not found'; END IF;
  SELECT * INTO d FROM public.order_pickup_details WHERE order_id = _order_id;
  SELECT * INTO h FROM public.order_pickup_handoffs WHERE order_id = _order_id;
  SELECT * INTO a FROM public.order_pickup_appointments WHERE order_id = _order_id AND status = 'confirmed';
  IF d.order_id IS NULL OR d.cancelled_at IS NOT NULL OR d.hold_reason IS NOT NULL OR h.picked_up_at IS NOT NULL OR a.id IS NULL THEN
    RETURN jsonb_build_object('monitoring', false, 'departed', false); END IF;
  IF NOT public.pickup_arrived(a.id, _user) OR _lat IS NULL OR _lng IS NULL OR _accuracy_m IS NULL OR _accuracy_m > s.max_accuracy_m
     OR _reading_at IS NULL OR _reading_at < now() - make_interval(secs => s.max_reading_age_s) THEN
    RETURN jsonb_build_object('monitoring', true, 'departed', false); END IF;
  _dist := public.pickup_distance_ft(_lat, _lng, a.latitude, a.longitude);
  IF _dist <= s.departure_radius_ft THEN RETURN jsonb_build_object('monitoring', true, 'departed', false); END IF;
  INSERT INTO public.order_pickup_events(order_id, appointment_id, user_id, kind, latitude, longitude, accuracy_m, distance_ft)
  VALUES (_order_id, a.id, _user, 'departure', _lat, _lng, _accuracy_m, _dist);
  UPDATE public.order_pickup_handoffs SET accepted_at = NULL, code_expires_at = NULL WHERE order_id = _order_id;
  PERFORM public.pickup_notify(_user, 'It looks like you left the meeting place. Are you safe? Check in again when you are back.', '/pickup');
  INSERT INTO public.pickup_safety_checkins(order_id, appointment_id, user_id, source, slot)
  VALUES (_order_id, a.id, _user, 'departure', 100 + (SELECT count(*) FROM public.pickup_safety_checkins k WHERE k.appointment_id = a.id AND k.user_id = _user AND k.source = 'departure'))
  ON CONFLICT DO NOTHING;
  RETURN jsonb_build_object('monitoring', true, 'departed', true);
END $function$;

-- "Can't find each other": one 15-minute extension per appointment, for someone who has arrived.
CREATE OR REPLACE FUNCTION public.pickup_coordination_extend(_order_id uuid, _user uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE o public.orders%ROWTYPE; a public.order_pickup_appointments%ROWTYPE;
BEGIN
  SELECT * INTO o FROM public.orders WHERE id = _order_id;
  IF NOT FOUND OR _user IS NULL OR _user NOT IN (o.buyer_id, o.seller_id) THEN RAISE EXCEPTION 'order not found'; END IF;
  SELECT * INTO a FROM public.order_pickup_appointments WHERE order_id = _order_id AND status = 'confirmed' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'no confirmed appointment'; END IF;
  IF NOT public.pickup_arrived(a.id, _user) THEN RETURN jsonb_build_object('ok', false, 'reason', 'check_in_first'); END IF;
  IF a.coordination_extended_at IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'already_used'); END IF;
  UPDATE public.order_pickup_appointments SET coordination_extended_at = now() WHERE id = a.id;
  INSERT INTO public.order_pickup_events(order_id, appointment_id, user_id, kind) VALUES (_order_id, a.id, _user, 'coordination');
  PERFORM public.pickup_notify(CASE WHEN _user = o.buyer_id THEN o.seller_id ELSE o.buyer_id END, 'The other person is at the meeting place and cannot find you. Open your pickup to coordinate.', '/pickup');
  RETURN jsonb_build_object('ok', true);
END $function$;

CREATE OR REPLACE FUNCTION public.pickup_handover_blockers(_order_id uuid) RETURNS text[]
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE o public.orders%ROWTYPE; d public.order_pickup_details%ROWTYPE; a public.order_pickup_appointments%ROWTYPE; _m text[] := '{}';
BEGIN
  SELECT * INTO o FROM public.orders WHERE id = _order_id;
  SELECT * INTO d FROM public.order_pickup_details WHERE order_id = _order_id;
  IF d.order_id IS NULL THEN RETURN ARRAY['not_protected']; END IF;
  SELECT * INTO a FROM public.order_pickup_appointments WHERE order_id = _order_id AND status = 'confirmed';
  IF o.payment_status <> 'paid' OR COALESCE(o.refunded_amount,0) > 0 OR o.status IN ('cancelled','refunded') OR d.cancelled_at IS NOT NULL THEN _m := array_append(_m, 'not_paid'); END IF;
  IF d.hold_reason IS NOT NULL THEN _m := array_append(_m, 'on_hold'); END IF;
  IF EXISTS (SELECT 1 FROM public.disputes x WHERE x.order_id = _order_id AND x.closed_at IS NULL) THEN _m := array_append(_m, 'dispute_open'); END IF;
  IF NOT (public.pickup_identity_valid(o.buyer_id) AND public.pickup_identity_valid(o.seller_id)) THEN _m := array_append(_m, 'identity'); END IF;
  IF a.id IS NULL THEN RETURN array_append(_m, 'appointment'); END IF;
  IF NOT (public.pickup_live_checked(a.id, o.buyer_id) AND public.pickup_live_checked(a.id, o.seller_id)) THEN _m := array_append(_m, 'liveness'); END IF;
  IF NOT public.pickup_arrived(a.id, o.buyer_id) THEN _m := array_append(_m, 'buyer_arrival'); END IF;
  IF NOT public.pickup_arrived(a.id, o.seller_id) THEN _m := array_append(_m, 'seller_arrival'); END IF;
  RETURN _m;
END $function$;

-- The buyer has inspected the item and accepts it. Only now does a fresh one-time code exist, and it expires.
CREATE OR REPLACE FUNCTION public.pickup_accept_item(_order_id uuid, _buyer uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE o public.orders%ROWTYPE; h public.order_pickup_handoffs%ROWTYPE; s public.pickup_protection_settings%ROWTYPE; _m text[]; _exp timestamptz; _appt uuid; _new text;
BEGIN
  SELECT * INTO s FROM public.pickup_protection_settings;
  SELECT * INTO o FROM public.orders WHERE id = _order_id FOR UPDATE;
  IF NOT FOUND OR o.buyer_id IS DISTINCT FROM _buyer THEN RAISE EXCEPTION 'order not found'; END IF;
  SELECT * INTO h FROM public.order_pickup_handoffs WHERE order_id = _order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'order is not a local pickup'; END IF;
  IF h.picked_up_at IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'completed'); END IF;
  _m := public.pickup_handover_blockers(_order_id);
  IF cardinality(_m) > 0 THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_ready', 'missing', to_jsonb(_m)); END IF;
  IF h.locked_until IS NOT NULL AND h.locked_until > now() THEN RETURN jsonb_build_object('ok', false, 'reason', 'locked', 'locked_until', h.locked_until); END IF;
  _exp := now() + make_interval(mins => s.code_ttl_minutes);
  -- A renewed code always differs from the one it replaces, so the previous code stops working at once.
  LOOP
    _new := lpad(((('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))::bit(32)::bigint) % 1000000)::text, 6, '0');
    EXIT WHEN _new IS DISTINCT FROM h.code;
  END LOOP;
  UPDATE public.order_pickup_handoffs SET accepted_at = COALESCE(accepted_at, now()), code_expires_at = _exp, failed_attempts = 0, code = _new
  WHERE order_id = _order_id;
  SELECT id INTO _appt FROM public.order_pickup_appointments WHERE order_id = _order_id AND status = 'confirmed';
  INSERT INTO public.order_pickup_events(order_id, appointment_id, user_id, kind) VALUES (_order_id, _appt, _buyer, CASE WHEN h.accepted_at IS NULL THEN 'accepted' ELSE 'code_issued' END);
  RETURN jsonb_build_object('ok', true, 'code_expires_at', _exp);
END $function$;

CREATE OR REPLACE FUNCTION public.pickup_open_case(_order_id uuid, _appointment uuid, _kind text, _reporter uuid, _against uuid, _reason text, _statement text, _hours integer, _hold text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE _id uuid;
BEGIN
  INSERT INTO public.order_pickup_cases(order_id, appointment_id, kind, reported_by, against, reason, statement, respond_by, status)
  VALUES (_order_id, _appointment, _kind, _reporter, _against, _reason, _statement, CASE WHEN _hours IS NULL THEN NULL ELSE now() + make_interval(hours => _hours) END,
          CASE WHEN _hours IS NULL THEN 'under_review' ELSE 'awaiting_response' END) RETURNING id INTO _id;
  UPDATE public.order_pickup_details SET hold_reason = _hold, held_at = now() WHERE order_id = _order_id;
  UPDATE public.order_pickup_handoffs SET accepted_at = NULL, code_expires_at = NULL WHERE order_id = _order_id;
  RETURN _id;
END $function$;

-- Reject the item: a reason and an explanation are required, photos are not. Handover stops and people review it.
CREATE OR REPLACE FUNCTION public.pickup_reject_item(_order_id uuid, _buyer uuid, _reason text, _statement text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE o public.orders%ROWTYPE; d public.order_pickup_details%ROWTYPE; h public.order_pickup_handoffs%ROWTYPE; a public.order_pickup_appointments%ROWTYPE;
  s public.pickup_protection_settings%ROWTYPE; _id uuid;
BEGIN
  SELECT * INTO s FROM public.pickup_protection_settings;
  SELECT * INTO o FROM public.orders WHERE id = _order_id FOR UPDATE;
  IF NOT FOUND OR o.buyer_id IS DISTINCT FROM _buyer THEN RAISE EXCEPTION 'order not found'; END IF;
  SELECT * INTO d FROM public.order_pickup_details WHERE order_id = _order_id FOR UPDATE;
  SELECT * INTO h FROM public.order_pickup_handoffs WHERE order_id = _order_id;
  IF d.order_id IS NULL OR d.cancelled_at IS NOT NULL OR h.picked_up_at IS NOT NULL THEN RAISE EXCEPTION 'pickup is not open'; END IF;
  IF d.hold_reason IS NOT NULL THEN RAISE EXCEPTION 'pickup is paused for review'; END IF;
  IF _reason IS NULL OR _reason NOT IN ('not_as_described','incorrect_condition','undisclosed_damage','wrong_item','suspected_counterfeit','missing_parts',
       'incorrect_specifications','nonfunctional','safety_concerns','changed_mind','other') THEN RAISE EXCEPTION 'choose a reason'; END IF;
  IF COALESCE(btrim(_statement),'') = '' THEN RAISE EXCEPTION 'an explanation is required'; END IF;
  SELECT * INTO a FROM public.order_pickup_appointments WHERE order_id = _order_id AND status = 'confirmed';
  IF NOT FOUND OR NOT public.pickup_arrived(a.id, _buyer) THEN RAISE EXCEPTION 'check in at the meeting place first'; END IF;
  _id := public.pickup_open_case(_order_id, a.id, 'rejection', _buyer, o.seller_id, _reason, btrim(_statement), s.rejection_response_hours, 'rejection');
  INSERT INTO public.order_pickup_events(order_id, appointment_id, user_id, kind, details) VALUES (_order_id, a.id, _buyer, 'rejected', jsonb_build_object('reason', _reason, 'case', _id));
  PERFORM public.pickup_notify(o.seller_id, 'The buyer did not accept "' || COALESCE(o.title,'item') || '" at pickup. Handover is paused and PullBid Live will review it. You can respond within ' || s.rejection_response_hours || ' hours.', '/pickup');
  PERFORM public.pickup_notify_staff('A buyer rejected an item at a Local Pickup. Funds are held; review required.', '/admin/pickup-protection');
  RETURN _id;
END $function$;

-- "I feel unsafe": everything stops at once. The other person is only told the appointment is paused.
CREATE OR REPLACE FUNCTION public.pickup_report_unsafe(_order_id uuid, _user uuid, _note text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE o public.orders%ROWTYPE; d public.order_pickup_details%ROWTYPE; h public.order_pickup_handoffs%ROWTYPE; _appt uuid; _id uuid; _other uuid;
BEGIN
  SELECT * INTO o FROM public.orders WHERE id = _order_id FOR UPDATE;
  IF NOT FOUND OR _user IS NULL OR _user NOT IN (o.buyer_id, o.seller_id) THEN RAISE EXCEPTION 'order not found'; END IF;
  SELECT * INTO d FROM public.order_pickup_details WHERE order_id = _order_id FOR UPDATE;
  SELECT * INTO h FROM public.order_pickup_handoffs WHERE order_id = _order_id;
  IF d.order_id IS NULL OR d.cancelled_at IS NOT NULL OR h.picked_up_at IS NOT NULL THEN RAISE EXCEPTION 'pickup is not open'; END IF;
  SELECT id INTO _id FROM public.order_pickup_cases WHERE order_id = _order_id AND kind = 'safety' AND status IN ('awaiting_response','under_review');
  IF _id IS NOT NULL THEN RETURN _id; END IF;
  _other := CASE WHEN _user = o.buyer_id THEN o.seller_id ELSE o.buyer_id END;
  SELECT id INTO _appt FROM public.order_pickup_appointments WHERE order_id = _order_id AND status = 'confirmed';
  _id := public.pickup_open_case(_order_id, _appt, 'safety', _user, _other, 'unsafe', NULLIF(btrim(_note),''), NULL, 'safety');
  INSERT INTO public.order_pickup_events(order_id, appointment_id, user_id, kind, details) VALUES (_order_id, _appt, _user, 'unsafe', jsonb_build_object('case', _id));
  PERFORM public.pickup_notify(_other, 'Appointment paused for administrative review.', '/pickup');
  PERFORM public.pickup_notify_staff('URGENT: a member reported feeling unsafe at a Local Pickup. Handover and funds are frozen.', '/admin/pickup-protection');
  RETURN _id;
END $function$;

-- Report that the other person did not come. Only someone who checked in can report, and only after the grace period.
CREATE OR REPLACE FUNCTION public.pickup_report_no_show(_order_id uuid, _reporter uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE o public.orders%ROWTYPE; d public.order_pickup_details%ROWTYPE; h public.order_pickup_handoffs%ROWTYPE; a public.order_pickup_appointments%ROWTYPE;
  s public.pickup_protection_settings%ROWTYPE; _other uuid; _id uuid;
BEGIN
  SELECT * INTO s FROM public.pickup_protection_settings;
  SELECT * INTO o FROM public.orders WHERE id = _order_id FOR UPDATE;
  IF NOT FOUND OR _reporter IS NULL OR _reporter NOT IN (o.buyer_id, o.seller_id) THEN RAISE EXCEPTION 'order not found'; END IF;
  SELECT * INTO d FROM public.order_pickup_details WHERE order_id = _order_id FOR UPDATE;
  SELECT * INTO h FROM public.order_pickup_handoffs WHERE order_id = _order_id;
  IF d.order_id IS NULL OR d.cancelled_at IS NOT NULL OR h.picked_up_at IS NOT NULL THEN RAISE EXCEPTION 'pickup is not open'; END IF;
  IF d.hold_reason IS NOT NULL THEN RAISE EXCEPTION 'pickup is paused for review'; END IF;
  SELECT * INTO a FROM public.order_pickup_appointments WHERE order_id = _order_id AND status = 'confirmed';
  IF NOT FOUND THEN RAISE EXCEPTION 'no confirmed appointment'; END IF;
  _other := CASE WHEN _reporter = o.buyer_id THEN o.seller_id ELSE o.buyer_id END;
  IF NOT public.pickup_arrived(a.id, _reporter) THEN RAISE EXCEPTION 'check in at the meeting place first'; END IF;
  IF now() < public.pickup_window_close(a) THEN RAISE EXCEPTION 'the waiting time is not over yet'; END IF;
  IF EXISTS (SELECT 1 FROM public.order_pickup_events e WHERE e.appointment_id = a.id AND e.user_id = _other AND e.kind = 'arrival') THEN
    RAISE EXCEPTION 'the other person checked in; report a problem instead'; END IF;
  _id := public.pickup_open_case(_order_id, a.id, CASE WHEN _other = o.buyer_id THEN 'no_show_buyer' ELSE 'no_show_seller' END, _reporter, _other, 'no_show', NULL, s.no_show_response_hours, 'no_show');
  PERFORM public.pickup_notify(_other, 'You were reported as not arriving for a pickup. Explain what happened within ' || s.no_show_response_hours || ' hours; nothing is decided before PullBid Live reviews it.', '/pickup');
  PERFORM public.pickup_notify_staff('A Local Pickup no-show was reported. The other person has ' || s.no_show_response_hours || ' hours to respond.', '/admin/pickup-protection');
  RETURN _id;
END $function$;

CREATE OR REPLACE FUNCTION public.pickup_respond_case(_case uuid, _user uuid, _response text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE c public.order_pickup_cases%ROWTYPE;
BEGIN
  SELECT * INTO c FROM public.order_pickup_cases WHERE id = _case FOR UPDATE;
  IF NOT FOUND OR _user IS NULL OR c.against IS DISTINCT FROM _user THEN RAISE EXCEPTION 'case not found'; END IF;
  IF c.status <> 'awaiting_response' THEN RAISE EXCEPTION 'this case no longer accepts a response'; END IF;
  IF COALESCE(btrim(_response),'') = '' THEN RAISE EXCEPTION 'an explanation is required'; END IF;
  UPDATE public.order_pickup_cases SET response = btrim(_response), responded_at = now(), status = 'under_review' WHERE id = _case;
  PERFORM public.pickup_notify_staff('A member responded to a Local Pickup case. Ready for review.', '/admin/pickup-protection');
  RETURN jsonb_build_object('ok', true);
END $function$;

-- A person (Owner or Admin) decides. Nothing here is automatic: no penalty, strike or refund order exists without this step.
CREATE OR REPLACE FUNCTION public.pickup_decide_case(_case uuid, _actor uuid, _decision text, _reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE c public.order_pickup_cases%ROWTYPE; o public.orders%ROWTYPE; d public.order_pickup_details%ROWTYPE; s public.pickup_protection_settings%ROWTYPE;
  _pen bigint; _off bigint; _pid uuid; _out jsonb := '{}'::jsonb;
BEGIN
  IF _actor IS NULL OR NOT (public.has_role(_actor,'owner') OR public.has_role(_actor,'admin')) THEN RAISE EXCEPTION 'only the Owner or an Admin can decide a case'; END IF;
  IF _decision NOT IN ('confirmed','dismissed') THEN RAISE EXCEPTION 'unknown decision'; END IF;
  IF COALESCE(btrim(_reason),'') = '' THEN RAISE EXCEPTION 'a reason is required'; END IF;
  SELECT * INTO s FROM public.pickup_protection_settings;
  SELECT * INTO c FROM public.order_pickup_cases WHERE id = _case FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'case not found'; END IF;
  IF c.status IN ('confirmed','dismissed') THEN RAISE EXCEPTION 'this case is already decided'; END IF;
  IF _actor IN (c.reported_by, c.against) THEN RAISE EXCEPTION 'you cannot decide your own case'; END IF;
  IF c.status = 'awaiting_response' AND now() < c.respond_by THEN RAISE EXCEPTION 'the member still has time to respond'; END IF;
  SELECT * INTO o FROM public.orders WHERE id = c.order_id FOR UPDATE;
  SELECT * INTO d FROM public.order_pickup_details WHERE order_id = c.order_id FOR UPDATE;
  UPDATE public.order_pickup_cases SET status = _decision, decided_by = _actor, decided_at = now(), decision_reason = btrim(_reason) WHERE id = _case;
  IF _decision = 'dismissed' THEN
    UPDATE public.order_pickup_details SET hold_reason = NULL, held_at = NULL WHERE order_id = c.order_id
      AND NOT EXISTS (SELECT 1 FROM public.order_pickup_cases x WHERE x.order_id = c.order_id AND x.id <> _case AND x.status IN ('awaiting_response','under_review'));
    PERFORM public.pickup_notify(c.reported_by, 'Your Local Pickup report was reviewed and not confirmed.', '/pickup');
    PERFORM public.pickup_notify(c.against, 'A Local Pickup report about you was reviewed and not confirmed. Nothing was charged.', '/pickup');
    RETURN jsonb_build_object('decision', 'dismissed');
  END IF;
  IF c.kind IN ('no_show_buyer','no_show_seller') THEN
    _pen := public.pickup_no_show_penalty_cents(d.merchandise_cents);
    UPDATE public.order_pickup_details SET cancelled_at = now() WHERE order_id = c.order_id;
    UPDATE public.order_pickup_appointments SET status = 'cancelled' WHERE order_id = c.order_id AND status IN ('confirmed','proposed');
    IF c.kind = 'no_show_buyer' THEN
      -- The protection fee already paid counts toward the penalty; only the rest comes out of the merchandise refund. Tax is refunded in full.
      _off := LEAST(d.protection_fee_cents, _pen);
      INSERT INTO public.pickup_penalties(order_id, case_id, responsible, responsible_id, affected_id, merchandise_cents, penalty_cents, fee_offset_cents, refund_merchandise_cents, compensation_bps)
      VALUES (c.order_id, _case, 'buyer', o.buyer_id, o.seller_id, d.merchandise_cents, _pen, _off, d.merchandise_cents - (_pen - _off), s.compensation_bps) RETURNING id INTO _pid;
      PERFORM public.verification_fund_add('reclassified_to_penalty', -_off, c.order_id, o.buyer_id, 'ppf-reclass:' || c.order_id::text);
      PERFORM public.verification_fund_add('protection_fee_refund', -(d.protection_fee_cents - _off), c.order_id, o.buyer_id, 'ppf-refund:' || c.order_id::text);
      _out := jsonb_build_object('refund_merchandise_cents', d.merchandise_cents - (_pen - _off), 'refund_protection_fee_cents', d.protection_fee_cents - _off, 'refund_tax', 'full');
    ELSE
      INSERT INTO public.pickup_penalties(order_id, case_id, responsible, responsible_id, affected_id, merchandise_cents, penalty_cents, fee_offset_cents, refund_merchandise_cents, compensation_bps)
      VALUES (c.order_id, _case, 'seller', o.seller_id, o.buyer_id, d.merchandise_cents, _pen, 0, d.merchandise_cents, s.compensation_bps) RETURNING id INTO _pid;
      PERFORM public.verification_fund_add('protection_fee_refund', -d.protection_fee_cents, c.order_id, o.buyer_id, 'ppf-refund:' || c.order_id::text);
      PERFORM public.seller_debt_add(o.seller_id, 'no_show_penalty', _pen, c.order_id, _pid, 'noshow:' || c.order_id::text, 'Confirmed Local Pickup no-show');
      _out := jsonb_build_object('refund_merchandise_cents', d.merchandise_cents, 'refund_protection_fee_cents', d.protection_fee_cents, 'refund_tax', 'full', 'refund_processing', 'full');
    END IF;
    _out := _out || jsonb_build_object('penalty_id', _pid, 'penalty_cents', _pen, 'strikes', public.pickup_add_strike(c.against, c.order_id, _case, _actor, 'Confirmed Local Pickup no-show'));
  END IF;
  -- Rejections and safety cases: the decision is recorded and the hold stays; money and any strike follow the existing dispute tools.
  PERFORM public.pickup_notify(c.reported_by, 'Your Local Pickup report was reviewed and confirmed.', '/pickup');
  IF c.against IS NOT NULL THEN PERFORM public.pickup_notify(c.against, 'A Local Pickup report about you was reviewed and confirmed. You can appeal.', '/pickup'); END IF;
  RETURN _out || jsonb_build_object('decision', 'confirmed');
END $function$;

-- Trusted server code calls this once the buyer's reduced refund has really gone out; only then is the penalty "collected".
CREATE OR REPLACE FUNCTION public.pickup_buyer_refund_recorded(_penalty uuid, _refund_reference text)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE p public.pickup_penalties%ROWTYPE;
BEGIN
  SELECT * INTO p FROM public.pickup_penalties WHERE id = _penalty;
  IF NOT FOUND OR p.responsible <> 'buyer' THEN RAISE EXCEPTION 'penalty not found'; END IF;
  IF COALESCE(btrim(_refund_reference),'') = '' THEN RAISE EXCEPTION 'a refund reference is required'; END IF;
  RETURN public.pickup_penalty_collect(_penalty, p.penalty_cents, 'buyer-refund:' || _penalty::text);
END $function$;

-- ───────────── Stricter versions of the two live handover steps ─────────────
CREATE OR REPLACE FUNCTION public.pickup_handoff_status(_user uuid, _order_ids uuid[])
RETURNS TABLE(order_id uuid, role text, code text, picked_up_at timestamptz, locked_until timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT h.order_id,
         CASE WHEN o.buyer_id = _user THEN 'buyer' ELSE 'seller' END,
         CASE WHEN o.buyer_id = _user AND h.picked_up_at IS NULL AND h.accepted_at IS NOT NULL AND h.code_expires_at > now()
                   AND cardinality(public.pickup_handover_blockers(h.order_id)) = 0
              THEN h.code END,
         h.picked_up_at,
         CASE WHEN h.locked_until > now() THEN h.locked_until END
  FROM public.order_pickup_handoffs h JOIN public.orders o ON o.id = h.order_id
  WHERE _user IS NOT NULL AND h.order_id = ANY(_order_ids) AND (o.buyer_id = _user OR o.seller_id = _user)
$function$;

CREATE OR REPLACE FUNCTION public.confirm_pickup_handoff(_order_id uuid, _seller uuid, _code text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE o public.orders%ROWTYPE; h public.order_pickup_handoffs%ROWTYPE; s public.pickup_protection_settings%ROWTYPE; _tries int; _release timestamptz; _m text[]; _appt uuid;
BEGIN
  SELECT * INTO s FROM public.pickup_protection_settings;
  SELECT * INTO o FROM public.orders WHERE id = _order_id FOR UPDATE;
  IF NOT FOUND OR o.seller_id IS DISTINCT FROM _seller THEN RAISE EXCEPTION 'order not found'; END IF;
  SELECT * INTO h FROM public.order_pickup_handoffs WHERE order_id = o.id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'order is not a local pickup'; END IF;
  IF h.picked_up_at IS NOT NULL THEN
    RETURN jsonb_build_object('ok', true, 'already', true, 'picked_up_at', h.picked_up_at);
  END IF;
  _m := public.pickup_handover_blockers(o.id);
  IF h.accepted_at IS NULL THEN _m := array_append(_m, 'buyer_acceptance'); END IF;
  IF cardinality(_m) > 0 THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_ready', 'missing', to_jsonb(_m)); END IF;
  IF h.locked_until IS NOT NULL AND h.locked_until > now() THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'locked', 'locked_until', h.locked_until);
  END IF;
  IF h.code_expires_at IS NULL OR h.code_expires_at <= now() THEN RETURN jsonb_build_object('ok', false, 'reason', 'code_expired'); END IF;
  IF _code IS NULL OR _code !~ '^[0-9]{6}$' OR _code <> h.code THEN
    _tries := h.failed_attempts + 1;
    IF _tries >= 5 THEN
      UPDATE public.order_pickup_handoffs SET failed_attempts = 0, locked_until = now() + interval '15 minutes' WHERE order_id = o.id;
      PERFORM public.pickup_notify(o.buyer_id, 'The wrong pickup code was entered 5 times for "' || COALESCE(o.title,'item') || '". Only share your code in person, when you have the item.', '/orders');
      RETURN jsonb_build_object('ok', false, 'reason', 'locked', 'locked_until', now() + interval '15 minutes');
    END IF;
    UPDATE public.order_pickup_handoffs SET failed_attempts = _tries WHERE order_id = o.id;
    RETURN jsonb_build_object('ok', false, 'reason', 'wrong_code', 'attempts_left', 5 - _tries);
  END IF;
  -- Four hours makes the earnings ELIGIBLE; tiers, screening, holds and debt recovery still decide what is released.
  _release := now() + make_interval(hours => s.payout_hours);
  UPDATE public.order_pickup_handoffs SET picked_up_at = now(), failed_attempts = 0, locked_until = NULL, code_expires_at = now() WHERE order_id = o.id;
  UPDATE public.order_pickup_appointments SET status = 'completed' WHERE order_id = o.id AND status = 'confirmed' RETURNING id INTO _appt;
  INSERT INTO public.order_pickup_events(order_id, appointment_id, user_id, kind) VALUES (o.id, _appt, _seller, 'completed');
  UPDATE public.orders SET buyer_received_at = now(), delivered_at = COALESCE(delivered_at, now()),
    status = 'delivered', shipping_status = 'delivered',
    payout_eligible_at = _release
  WHERE id = o.id;
  INSERT INTO public.shipment_events(order_id, shipping_status, source, message)
  VALUES (o.id, 'delivered', 'pickup_code', 'Handed over in person with the buyer''s pickup code');
  INSERT INTO public.payout_ledger_events(seller_id, order_id, event, amount_cents, reason, details)
  VALUES (o.seller_id, o.id, 'release_scheduled', round(COALESCE(o.seller_payout_amount,0)*100)::bigint,
          'pickup_code_confirmed', jsonb_build_object('release_at', _release));
  PERFORM public.screen_new_seller_delivery(o.id);
  PERFORM public.pickup_notify(o.buyer_id, 'Pickup complete for "' || COALESCE(o.title,'item') || '". If you did not collect it, report a problem now.', '/orders');
  PERFORM public.pickup_notify(o.seller_id, 'Pickup confirmed for "' || COALESCE(o.title,'item') || '".', '/payouts');
  RETURN jsonb_build_object('ok', true, 'already', false, 'picked_up_at', now());
END $function$;

-- Owner Finance figures in one read (totals only; the Owner pages read the ledgers for detail).
CREATE OR REPLACE FUNCTION public.pickup_finance_overview() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT jsonb_build_object(
    'wallet_available_cents', (SELECT COALESCE(sum(available_delta),0) FROM public.compensation_ledger),
    'wallet_reserved_cents', (SELECT COALESCE(sum(reserved_delta),0) FROM public.compensation_ledger),
    'wallet_credited_cents', (SELECT COALESCE(sum(available_delta),0) FROM public.compensation_ledger WHERE kind='credit'),
    'wallet_redeemed_cents', (SELECT COALESCE(-sum(reserved_delta),0) FROM public.compensation_ledger WHERE kind='redeem'),
    'wallet_restored_cents', (SELECT COALESCE(sum(available_delta),0) FROM public.compensation_ledger WHERE kind='restore'),
    'wallet_members', (SELECT count(DISTINCT user_id) FROM public.compensation_ledger),
    'debt_assessed_cents', (SELECT COALESCE(sum(amount_cents),0) FROM public.seller_debts),
    'debt_recovered_cents', (SELECT COALESCE(sum(recovered_cents),0) FROM public.seller_debts),
    'debt_open_cents', (SELECT COALESCE(sum(amount_cents - recovered_cents),0) FROM public.seller_debts),
    'debt_sellers', (SELECT count(DISTINCT seller_id) FROM public.seller_debts WHERE recovered_cents < amount_cents),
    'debt_by_kind', (SELECT COALESCE(jsonb_object_agg(kind, x),'{}'::jsonb) FROM (SELECT kind, jsonb_build_object('assessed_cents', sum(amount_cents), 'recovered_cents', sum(recovered_cents)) x FROM public.seller_debts GROUP BY kind) q),
    'penalties_count', (SELECT count(*) FROM public.pickup_penalties),
    'penalties_assessed_cents', (SELECT COALESCE(sum(penalty_cents),0) FROM public.pickup_penalties),
    'penalties_collected_cents', (SELECT COALESCE(sum(collected_cents),0) FROM public.pickup_penalties),
    'penalties_compensated_cents', (SELECT COALESCE(sum(compensated_cents),0) FROM public.pickup_penalties),
    'penalties_revenue_cents', (SELECT COALESCE(sum(revenue_cents),0) FROM public.pickup_penalties),
    'pickups_total', (SELECT count(*) FROM public.order_pickup_details),
    'pickups_completed', (SELECT count(*) FROM public.order_pickup_handoffs h JOIN public.order_pickup_details d ON d.order_id = h.order_id WHERE h.picked_up_at IS NOT NULL),
    'pickups_on_hold', (SELECT count(*) FROM public.order_pickup_details WHERE hold_reason IS NOT NULL),
    'cases_open', (SELECT count(*) FROM public.order_pickup_cases WHERE status IN ('awaiting_response','under_review')),
    'suspensions_active', (SELECT count(*) FROM public.pickup_suspensions WHERE lifted_at IS NULL)) $function$;

-- Internal: claim a notice, then send it. Returns 1 when it was sent now, 0 when it had been sent before.
CREATE OR REPLACE FUNCTION public.pickup_notice_once(_key text, _order uuid, _user uuid, _kind text, _body text, _link text) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE _n integer;
BEGIN
  INSERT INTO public.pickup_notices_sent(key, order_id, user_id, kind) VALUES (_key, _order, _user, _kind) ON CONFLICT (key) DO NOTHING;
  GET DIAGNOSTICS _n = ROW_COUNT;
  IF _n = 0 THEN RETURN 0; END IF;
  IF _user IS NULL THEN PERFORM public.pickup_notify_staff(_body, _link); ELSE PERFORM public.pickup_notify(_user, _body, _link); END IF;
  RETURN 1;
END $function$;
-- Run on a schedule by trusted server code. Sends each reminder once: 24 hours and 1 hour before a confirmed appointment,
-- "the address is available", "the other person has not arrived" (to someone waiting, never as a fault), and "schedule before the deadline".
CREATE OR REPLACE FUNCTION public.pickup_send_due_reminders() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE s public.pickup_protection_settings%ROWTYPE; r record; u uuid; _other uuid; _sent integer := 0; _title text;
BEGIN
  SELECT * INTO s FROM public.pickup_protection_settings;
  FOR r IN SELECT a.id, a.order_id, a.starts_at, o.buyer_id, o.seller_id, COALESCE(o.title,'item') title, public.pickup_window_close(a) closes
    FROM public.order_pickup_appointments a JOIN public.order_pickup_details d ON d.order_id = a.order_id JOIN public.orders o ON o.id = a.order_id
    JOIN public.order_pickup_handoffs h ON h.order_id = a.order_id
    WHERE a.status = 'confirmed' AND d.cancelled_at IS NULL AND d.hold_reason IS NULL AND h.picked_up_at IS NULL
      AND a.starts_at > now() - interval '2 hours' AND a.starts_at <= now() + interval '24 hours' LOOP
    _title := '"' || r.title || '"';
    FOREACH u IN ARRAY ARRAY[r.buyer_id, r.seller_id] LOOP
      _other := CASE WHEN u = r.buyer_id THEN r.seller_id ELSE r.buyer_id END;
      IF now() < r.starts_at - interval '1 hour' THEN
        _sent := _sent + public.pickup_notice_once('24h:' || r.id || ':' || u, r.order_id, u, '24h',
          'Reminder: your pickup of ' || _title || ' is within 24 hours.' || CASE WHEN public.pickup_live_checked(r.id, u) THEN '' ELSE ' Complete your live check before the meeting so the address can be shown.' END, '/pickup');
      ELSIF now() < r.starts_at THEN
        _sent := _sent + public.pickup_notice_once('1h:' || r.id || ':' || u, r.order_id, u, '1h',
          'Your pickup of ' || _title || ' is within the hour.' || CASE WHEN public.pickup_live_checked(r.id, u) THEN '' ELSE ' You still need to complete your live check.' END, '/pickup');
      END IF;
      IF now() >= r.starts_at - make_interval(mins => s.address_release_minutes) AND now() < r.closes
         AND public.pickup_live_checked(r.id, r.buyer_id) AND public.pickup_live_checked(r.id, r.seller_id) THEN
        _sent := _sent + public.pickup_notice_once('address:' || r.id || ':' || u, r.order_id, u, 'address', 'The meeting address for ' || _title || ' is now available in Local Pickup.', '/pickup');
      END IF;
      IF now() >= r.starts_at AND now() < r.closes + interval '1 hour' AND public.pickup_arrived(r.id, u) AND NOT public.pickup_arrived(r.id, _other) THEN
        _sent := _sent + public.pickup_notice_once('waiting:' || r.id || ':' || u, r.order_id, u, 'waiting',
          'The other person has not checked in yet for ' || _title || '. Stay somewhere public. You can use "Can''t find each other", or report a no-show once the waiting time ends.', '/pickup');
      END IF;
    END LOOP;
  END LOOP;
  FOR r IN SELECT d.order_id, o.buyer_id, o.seller_id, COALESCE(o.title,'item') title,
      CASE WHEN d.buyer_extension_at IS NOT NULL AND d.seller_extension_at IS NOT NULL THEN d.max_deadline_at ELSE d.deadline_at END last_day
    FROM public.order_pickup_details d JOIN public.orders o ON o.id = d.order_id JOIN public.order_pickup_handoffs h ON h.order_id = d.order_id
    WHERE d.cancelled_at IS NULL AND d.hold_reason IS NULL AND h.picked_up_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM public.order_pickup_appointments a WHERE a.order_id = d.order_id AND a.status = 'confirmed') LOOP
    IF r.last_day > now() AND r.last_day <= now() + interval '48 hours' THEN
      FOREACH u IN ARRAY ARRAY[r.buyer_id, r.seller_id] LOOP
        _sent := _sent + public.pickup_notice_once('deadline:' || r.order_id || ':' || u, r.order_id, u, 'deadline', 'Your pickup of "' || r.title || '" has no confirmed time yet and must happen within 48 hours. Agree a time in Local Pickup.', '/pickup');
      END LOOP;
    END IF;
  END LOOP;
  RETURN jsonb_build_object('sent', _sent);
END $function$;
-- Run on a schedule. Closes proposals whose time has passed, and tells staff about pickups nobody attended or that ran past
-- their last day. It never decides fault, cancels, refunds or penalises: a person does that in the Protection Center.
CREATE OR REPLACE FUNCTION public.pickup_sweep_overdue() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE r record; _expired integer := 0; _missed integer := 0; _overdue integer := 0; _n integer;
BEGIN
  UPDATE public.order_pickup_appointments SET status = 'expired' WHERE status = 'proposed' AND starts_at <= now();
  GET DIAGNOSTICS _expired = ROW_COUNT;
  FOR r IN SELECT a.id, a.order_id, o.buyer_id, o.seller_id, COALESCE(o.title,'item') title
    FROM public.order_pickup_appointments a JOIN public.order_pickup_details d ON d.order_id = a.order_id JOIN public.orders o ON o.id = a.order_id
    JOIN public.order_pickup_handoffs h ON h.order_id = a.order_id
    WHERE a.status = 'confirmed' AND d.cancelled_at IS NULL AND d.hold_reason IS NULL AND h.picked_up_at IS NULL
      AND public.pickup_window_close(a) + interval '24 hours' < now()
      AND NOT public.pickup_arrived(a.id, o.buyer_id) AND NOT public.pickup_arrived(a.id, o.seller_id) LOOP
    UPDATE public.order_pickup_appointments SET status = 'expired' WHERE id = r.id AND status = 'confirmed';
    GET DIAGNOSTICS _n = ROW_COUNT;
    IF _n > 0 THEN
      _missed := _missed + 1;
      PERFORM public.pickup_notice_once('missed:' || r.id || ':' || r.buyer_id, r.order_id, r.buyer_id, 'missed', 'Nobody checked in for the pickup of "' || r.title || '". Agree a new time in Local Pickup.', '/pickup');
      PERFORM public.pickup_notice_once('missed:' || r.id || ':' || r.seller_id, r.order_id, r.seller_id, 'missed', 'Nobody checked in for the pickup of "' || r.title || '". Agree a new time in Local Pickup.', '/pickup');
      PERFORM public.pickup_notice_once('missed:' || r.id || ':staff', r.order_id, NULL, 'missed', 'A pickup appointment passed with nobody checking in. No fault was assigned.', '/admin/pickup-protection?view=appointments');
    END IF;
  END LOOP;
  FOR r IN SELECT d.order_id FROM public.order_pickup_details d JOIN public.order_pickup_handoffs h ON h.order_id = d.order_id
    WHERE d.cancelled_at IS NULL AND d.hold_reason IS NULL AND h.picked_up_at IS NULL
      AND CASE WHEN d.buyer_extension_at IS NOT NULL AND d.seller_extension_at IS NOT NULL THEN d.max_deadline_at ELSE d.deadline_at END < now()
      AND NOT EXISTS (SELECT 1 FROM public.order_pickup_appointments a WHERE a.order_id = d.order_id AND a.status = 'confirmed') LOOP
    _overdue := _overdue + public.pickup_notice_once('overdue:' || r.order_id, r.order_id, NULL, 'overdue', 'A paid pickup passed its last day without being completed. It needs a person to review it.', '/admin/pickup-protection?view=appointments');
  END LOOP;
  RETURN jsonb_build_object('proposals_expired', _expired, 'appointments_missed', _missed, 'overdue_flagged', _overdue);
END $function$;

-- ───────────── Seller debt and withdrawals ─────────────
-- Applies a seller's AVAILABLE earnings (already delivered, released by tier, not blocked, not already promised to a
-- withdrawal in progress) to what they owe, oldest debt first, and marks those earnings as used so they cannot also be
-- withdrawn. Nothing is ever taken from a bank account or card. The same reference never recovers twice.
CREATE OR REPLACE FUNCTION public.pickup_settle_debt_from_available(_seller uuid, _key text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE _avail bigint; _inflight bigint; r jsonb; _rec bigint; _held bigint; _credit bigint; _left bigint; o record; _share bigint; _pct integer;
  _part record; _back bigint := 0; _carry bigint := 0; _done boolean;
  -- shipping-shortfall-recovery package, when installed: this same step also keeps back amounts a seller may still
  -- dispute and gives back amounts that were held or recovered above what is owed
  _ship boolean := false;   -- shipping-shortfall-recovery is not installed
BEGIN
  IF _seller IS NULL OR COALESCE(_key,'') = '' THEN RAISE EXCEPTION 'a seller and a reference are required'; END IF;
  IF NOT public.pickup_programme_enabled() OR (public.seller_debt_balance(_seller) = 0 AND NOT _ship) THEN
    RETURN jsonb_build_object('recovered_cents', 0, 'debt_left_cents', public.seller_debt_balance(_seller));
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('payout:' || _seller::text));   -- the same lock a withdrawal request takes
  SELECT COALESCE(available_cents,0) INTO _avail FROM public.v_seller_available_balance WHERE seller_id = _seller;
  SELECT COALESCE(sum(amount_cents),0) INTO _inflight FROM public.payout_requests WHERE user_id = _seller AND status IN ('requested','processing');
  -- the same reference asked again changes no order: what it did the first time is already on the payout record
  _done := EXISTS (SELECT 1 FROM public.payout_ledger_events e WHERE e.seller_id = _seller AND e.details->>'reference' = _key
                     AND e.reason IN ('seller_debt_recovered','shipping_amount_held','shipping_amount_returned'));
  r := public.recover_seller_debt(_seller, GREATEST(COALESCE(_avail,0) - _inflight, 0), NULL, _key);
  _rec := (r->>'recovered_cents')::bigint; _held := COALESCE((r->>'held_cents')::bigint, 0); _credit := COALESCE((r->>'credit_cents')::bigint, 0);
  IF NOT (r->>'already')::boolean AND NOT _done THEN
    _pct := public.seller_release_pct(_seller);
    -- Earnings applied to an amount owed, and earnings kept back during a dispute time, are marked as used on the
    -- seller's orders, so neither can also be withdrawn. Each is recorded under its own reason.
    FOR _part IN SELECT * FROM (VALUES (_rec, 'seller_debt_recovered'), (_held, 'shipping_amount_held')) v(cents, reason) LOOP
      _left := _part.cents;
      CONTINUE WHEN _left <= 0;
      FOR o IN SELECT id, GREATEST(0, floor(COALESCE(seller_payout_amount,0) * _pct) - COALESCE(payout_paid_amount_cents,0))::bigint AS owed
        FROM public.orders WHERE seller_id = _seller AND payment_status = 'paid' AND COALESCE(refunded_amount,0) = 0
          AND (carrier_delivered_at IS NOT NULL OR envelope_mailed_at IS NOT NULL) AND payout_eligible_at <= now() AND payout_paid_at IS NULL
          AND public.order_payout_block_reason(id) IS NULL
        ORDER BY payout_eligible_at, id FOR UPDATE LOOP
        EXIT WHEN _left <= 0;
        CONTINUE WHEN o.owed <= 0;
        _share := LEAST(_left, o.owed);
        UPDATE public.orders SET payout_paid_amount_cents = COALESCE(payout_paid_amount_cents,0) + _share,
          payout_paid_at = CASE WHEN COALESCE(payout_paid_amount_cents,0) + _share >= COALESCE(seller_payout_amount,0)*100 THEN now() ELSE payout_paid_at END
        WHERE id = o.id;
        INSERT INTO public.payout_ledger_events(seller_id, order_id, event, amount_cents, reason, details)
        VALUES (_seller, o.id, 'payout_allocated', _share, _part.reason, jsonb_build_object('reference', _key, 'release_pct', _pct));
        _left := _left - _share;
      END LOOP;
      IF _left > 0 THEN RAISE EXCEPTION 'recovered earnings could not be matched to orders'; END IF;
    END LOOP;
    -- An amount given back (held but not owed, or recovered above what was owed) becomes available earnings again on
    -- the very orders it was kept from, newest first, and never more than was kept from each order.
    _left := _credit;
    IF _left > 0 THEN
      FOR o IN SELECT x.id, LEAST(COALESCE(x.payout_paid_amount_cents,0),
                 (SELECT COALESCE(sum(CASE WHEN e.reason = 'shipping_amount_returned' THEN -e.amount_cents ELSE e.amount_cents END),0)
                    FROM public.payout_ledger_events e WHERE e.order_id = x.id AND e.seller_id = _seller
                     AND e.reason IN ('seller_debt_recovered','shipping_amount_held','shipping_amount_returned')))::bigint AS kept
        FROM public.orders x WHERE x.seller_id = _seller AND x.payment_status = 'paid' AND COALESCE(x.refunded_amount,0) = 0
          AND COALESCE(x.payout_paid_amount_cents,0) > 0 AND public.order_payout_block_reason(x.id) IS NULL
        ORDER BY x.payout_eligible_at DESC NULLS LAST, x.id FOR UPDATE LOOP
        EXIT WHEN _left <= 0;
        CONTINUE WHEN o.kept <= 0;
        _share := LEAST(_left, o.kept);
        UPDATE public.orders SET payout_paid_amount_cents = payout_paid_amount_cents - _share,
          payout_paid_at = CASE WHEN payout_paid_amount_cents - _share >= COALESCE(seller_payout_amount,0)*100 THEN payout_paid_at ELSE NULL END
        WHERE id = o.id;
        INSERT INTO public.payout_ledger_events(seller_id, order_id, event, amount_cents, reason, details)
        VALUES (_seller, o.id, 'adjustment', _share, 'shipping_amount_returned', jsonb_build_object('reference', _key, 'direction', 'back_to_available_earnings'));
        _left := _left - _share; _back := _back + _share;
      END LOOP;
      -- Whatever could not be placed right now (its order is refunded or on hold) is never lost: it waits for the next release.
      IF _left > 0 THEN
        _carry := _left;
      END IF;
    END IF;
    IF _rec > 0 THEN
      PERFORM public.pickup_notify(_seller, 'Part of your available earnings was applied to an amount you owe PullBid Live. See Amounts Owed for the details.', '/seller/debts');
    END IF;
    IF _back > 0 THEN
      PERFORM public.pickup_notify(_seller, '$' || to_char(_back / 100.0, 'FM999990.00') || ' for a shipping cost difference was added back to your available earnings.', '/seller/debts');
    END IF;
  END IF;
  RETURN jsonb_build_object('recovered_cents', _rec, 'debt_left_cents', public.seller_debt_balance(_seller),
    'held_cents', _held, 'returned_cents', CASE WHEN _done OR (r->>'already')::boolean THEN 0 ELSE _back END, 'carried_cents', _carry);
END $function$;
-- Scheduled: applies available earnings to every open debt, so recovery does not wait for the seller to ask for a withdrawal.
-- With the shipping package installed it also visits sellers who have an amount to keep back during a dispute time
-- or an amount waiting to be returned.
CREATE OR REPLACE FUNCTION public.pickup_recover_debts_due() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE s record; _n integer := 0; _total bigint := 0; _held bigint := 0; _returned bigint := 0; r jsonb;
BEGIN
  IF NOT public.pickup_programme_enabled() THEN RETURN jsonb_build_object('sellers', 0, 'recovered_cents', 0); END IF;
  FOR s IN SELECT DISTINCT seller_id FROM public.seller_debts WHERE recovered_cents < amount_cents LOOP
    BEGIN
      r := public.pickup_settle_debt_from_available(s.seller_id, 'sweep:' || s.seller_id::text || ':' || gen_random_uuid()::text);
    EXCEPTION WHEN serialization_failure THEN CONTINUE;   -- a shipping record was being changed at that moment; the next run looks again
    END;
    IF (r->>'recovered_cents')::bigint > 0 THEN _n := _n + 1; _total := _total + (r->>'recovered_cents')::bigint; END IF;
    _held := _held + COALESCE((r->>'held_cents')::bigint, 0); _returned := _returned + COALESCE((r->>'returned_cents')::bigint, 0);
  END LOOP;
  RETURN jsonb_build_object('sellers', _n, 'recovered_cents', _total, 'held_cents', _held, 'returned_cents', _returned);
END $function$;
-- The live withdrawal rule with one addition (marked): a seller who still owes PullBid Live cannot request a withdrawal.
CREATE OR REPLACE FUNCTION public.assert_payout_within_available_balance()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_available bigint;
  v_unscanned_count int;
  v_active_hold int;
  v_in_progress bigint;
BEGIN
  -- One withdrawal decision per seller at a time (carried from the withdrawal-concurrency repair).
  PERFORM pg_advisory_xact_lock(hashtext('payout:' || NEW.user_id::text));

  -- Block if active account hold
  SELECT COUNT(*) INTO v_active_hold
  FROM public.account_holds
  WHERE user_id = NEW.user_id AND status = 'active';
  IF v_active_hold > 0 THEN
    RAISE EXCEPTION 'Payouts are paused: your account has an active hold. Contact support.';
  END IF;

  -- Local Pickup protection: no withdrawal while the seller owes PullBid Live (earnings are applied to the debt first).
  IF NOT public.seller_withdrawal_allowed(NEW.user_id) THEN
    RAISE EXCEPTION 'Withdrawals are paused until the amount you owe PullBid Live has been recovered from your earnings.';
  END IF;

  -- Block if any label-created order over 5 days without scan
  SELECT COUNT(*) INTO v_unscanned_count
  FROM public.orders
  WHERE seller_id = NEW.user_id
    AND shipping_status = 'label_created'
    AND first_scan_at IS NULL
    AND label_purchased_at < now() - interval '5 days';
  IF v_unscanned_count > 0 THEN
    RAISE EXCEPTION 'You have % shipment(s) where the carrier never scanned the label. Drop them off or void them before requesting payout.', v_unscanned_count;
  END IF;

  -- Check available balance
  SELECT COALESCE(available_cents, 0) INTO v_available
  FROM public.v_seller_available_balance
  WHERE seller_id = NEW.user_id;

  -- Withdrawals already in progress count against the balance (carried from the withdrawal-concurrency repair).
  SELECT COALESCE(sum(amount_cents), 0) INTO v_in_progress
  FROM public.payout_requests
  WHERE user_id = NEW.user_id AND status IN ('requested','processing');

  IF NEW.amount_cents > COALESCE(v_available, 0) - v_in_progress THEN
    RAISE EXCEPTION 'Requested % cents exceeds available balance % cents. Funds are held until carrier confirmation.', NEW.amount_cents, GREATEST(0, COALESCE(v_available,0) - v_in_progress);
  END IF;

  RETURN NEW;
END$function$
;
CREATE OR REPLACE FUNCTION public.assert_platform_revenue_traceable()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.kind IN ('shipping_margin','marketplace_commission','intl_processing_fee','stripe_processing_fee','sales_tax_collected','sales_tax_refund')
     AND NEW.order_id IS NULL THEN
    RAISE EXCEPTION 'platform_revenue.% requires order_id', NEW.kind;
  END IF;
  RETURN NEW;
END;
$function$;

-- ───────────── Pickup checkout: one itemized price, payment, sales tax held apart, refunds and receipts ─────────────
-- Test Mode only. A real pickup payment cannot start until a separately approved change removes that refusal.
CREATE TABLE IF NOT EXISTS public.pickup_checkouts (
  order_id uuid PRIMARY KEY, buyer_id uuid NOT NULL, seller_id uuid NOT NULL, listing_id uuid NOT NULL,
  environment text NOT NULL CHECK (environment IN ('sandbox','live')),
  merchandise_cents bigint NOT NULL CHECK (merchandise_cents > 0), seller_payout_cents bigint NOT NULL CHECK (seller_payout_cents >= 0),
  protection_fee_cents bigint NOT NULL CHECK (protection_fee_cents >= 0), tax_cents bigint, total_cents bigint, tax_reference text, tax_jurisdiction text,
  policy_version text NOT NULL, policy_accepted_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','quoted','paid','cancelled','expired','returned')),
  session_reference text, expires_at timestamptz NOT NULL, payment_reference text, paid_at timestamptz, tax_transaction_reference text,
  refunded_merchandise_cents bigint NOT NULL DEFAULT 0, refunded_fee_cents bigint NOT NULL DEFAULT 0, refunded_tax_cents bigint NOT NULL DEFAULT 0,
  closed_reason text, created_at timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX IF NOT EXISTS pickup_checkouts_one_hold ON public.pickup_checkouts(listing_id) WHERE status IN ('open','quoted');
CREATE UNIQUE INDEX IF NOT EXISTS pickup_checkouts_one_payment ON public.pickup_checkouts(payment_reference) WHERE payment_reference IS NOT NULL;
CREATE INDEX IF NOT EXISTS pickup_checkouts_buyer ON public.pickup_checkouts(buyer_id, created_at DESC);
CREATE TABLE IF NOT EXISTS public.pickup_checkout_refunds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid NOT NULL REFERENCES public.pickup_checkouts(order_id),
  merchandise_cents bigint NOT NULL CHECK (merchandise_cents >= 0), fee_cents bigint NOT NULL CHECK (fee_cents >= 0), tax_cents bigint NOT NULL CHECK (tax_cents >= 0),
  refund_reference text NOT NULL UNIQUE, tax_reversal_reference text, reason text NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
-- Sales tax is money held for the tax authority: its own permanent record, never seller earnings, never PullBid Live revenue.
CREATE TABLE IF NOT EXISTS public.pickup_tax_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid NOT NULL, environment text NOT NULL CHECK (environment IN ('sandbox','live')),
  kind text NOT NULL CHECK (kind IN ('collected','refunded')), amount_cents bigint NOT NULL CHECK ((kind = 'collected' AND amount_cents > 0) OR (kind = 'refunded' AND amount_cents < 0)),
  jurisdiction text, reference text NOT NULL, idem_key text NOT NULL UNIQUE, created_at timestamptz NOT NULL DEFAULT now());
-- Commission and the buyer's card-processing line follow the existing Marketplace rules; both are fixed before the price is shown.
ALTER TABLE public.pickup_checkouts ADD COLUMN IF NOT EXISTS commission_cents bigint NOT NULL DEFAULT 0 CHECK (commission_cents >= 0),
  ADD COLUMN IF NOT EXISTS processing_fee_cents bigint NOT NULL DEFAULT 0 CHECK (processing_fee_cents >= 0),
  ADD COLUMN IF NOT EXISTS refunded_processing_cents bigint NOT NULL DEFAULT 0 CHECK (refunded_processing_cents >= 0);
ALTER TABLE public.pickup_checkout_refunds ADD COLUMN IF NOT EXISTS processing_cents bigint NOT NULL DEFAULT 0 CHECK (processing_cents >= 0);
-- Compensation Wallet credit used toward a pickup. total_cents is always what the card pays; the credit is the rest of the price.
ALTER TABLE public.pickup_checkouts ADD COLUMN IF NOT EXISTS credit_applied_cents bigint NOT NULL DEFAULT 0 CHECK (credit_applied_cents >= 0),
  ADD COLUMN IF NOT EXISTS restored_credit_cents bigint NOT NULL DEFAULT 0 CHECK (restored_credit_cents >= 0);
ALTER TABLE public.pickup_checkout_refunds ADD COLUMN IF NOT EXISTS credit_cents bigint NOT NULL DEFAULT 0 CHECK (credit_cents >= 0);
-- The 2% protection fee is the buyer's, on top of the item price, and goes to the Verification Fund. The seller commission and the
-- seller's earnings are parts of the item price only. This rule makes it impossible to record the fee inside either of them.
ALTER TABLE public.pickup_checkouts ADD CONSTRAINT pickup_checkouts_fee_apart CHECK (commission_cents + seller_payout_cents <= merchandise_cents);
ALTER TABLE public.pickup_checkouts ADD CONSTRAINT pickup_checkouts_credit_back CHECK (restored_credit_cents <= credit_applied_cents);
CREATE TRIGGER pickup_tax_ledger_permanent BEFORE UPDATE OR DELETE ON public.pickup_tax_ledger FOR EACH ROW EXECUTE FUNCTION public.pickup_append_only();
CREATE TRIGGER pickup_checkout_refunds_permanent BEFORE UPDATE OR DELETE ON public.pickup_checkout_refunds FOR EACH ROW EXECUTE FUNCTION public.pickup_append_only();

-- Payment windows that ran out: the item is free again and the unpaid order is closed. Safe to repeat.
CREATE OR REPLACE FUNCTION public.pickup_checkout_expire_due(_listing uuid DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE _n integer;
BEGIN
  PERFORM public.compensation_release('pickup:' || order_id::text) FROM public.pickup_checkouts
   WHERE status IN ('open','quoted') AND expires_at < now() AND credit_applied_cents > 0 AND (_listing IS NULL OR listing_id = _listing);
  WITH x AS (UPDATE public.pickup_checkouts SET status = 'expired', closed_reason = 'the payment window ended'
              WHERE status IN ('open','quoted') AND expires_at < now() AND (_listing IS NULL OR listing_id = _listing) RETURNING order_id)
  UPDATE public.orders o SET status = 'cancelled' FROM x WHERE o.id = x.order_id AND o.payment_status <> 'paid';
  GET DIAGNOSTICS _n = ROW_COUNT;
  RETURN _n;
END $function$;

-- Step 1, before any price is shown: both people must already be allowed to do a pickup, and the item is held for this buyer.
CREATE OR REPLACE FUNCTION public.pickup_checkout_open(_buyer uuid, _listing uuid, _merchandise_cents bigint, _seller_payout_cents bigint, _environment text, _policy_version text, _accepted_at timestamptz)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE _seller uuid; _title text; _image text; _city text; _stock integer; _sold integer; _order uuid; c public.pickup_checkouts%ROWTYPE; s public.pickup_protection_settings%ROWTYPE;
BEGIN
  SELECT * INTO s FROM public.pickup_protection_settings;
  IF NOT s.enabled THEN RAISE EXCEPTION 'local pickup protection is switched off'; END IF;
  IF _environment IS DISTINCT FROM 'sandbox' THEN RAISE EXCEPTION 'real pickup payments are not released'; END IF;
  SELECT l.seller_id, l.title, l.image_url, GREATEST(COALESCE(l.quantity,1),1), COALESCE(l.sold_count,0), p.city INTO _seller, _title, _image, _stock, _sold, _city FROM public.listings l JOIN public.listing_pickup_options o ON o.listing_id = l.id AND o.mode <> 'shipping'
    JOIN public.pickup_places p ON p.id = o.place_id AND p.active WHERE l.id = _listing;
  IF NOT FOUND THEN RAISE EXCEPTION 'this item is not offered for local pickup'; END IF;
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
    ship_name, ship_address, ship_city, ship_zip)
  VALUES (_seller, _buyer, _listing, 1, _image, COALESCE(_title, 'Local Pickup item'), _merchandise_cents / 100.0, _seller_payout_cents / 100.0, 'pending', 'pending', 0, NULL, 'pending_shipment',
    'Local Pickup', 'In-person handover (no shipping)', COALESCE(_city, 'Local Pickup'), '') RETURNING id INTO _order;
  INSERT INTO public.pickup_checkouts(order_id, buyer_id, seller_id, listing_id, environment, merchandise_cents, seller_payout_cents, protection_fee_cents, policy_version, policy_accepted_at, expires_at)
  VALUES (_order, _buyer, _seller, _listing, _environment, _merchandise_cents, _seller_payout_cents, public.pickup_protection_fee_cents(_merchandise_cents), btrim(_policy_version), _accepted_at, now() + interval '32 minutes');
  RETURN jsonb_build_object('order_id', _order, 'previous_session', c.session_reference);
END $function$;

-- Between the tax answer and the price: the seller's commission (existing weekly rules) and the buyer's card-processing line
-- (existing Marketplace rule). Only while nothing has been shown or paid; the seller's earnings are the item minus commission.
CREATE OR REPLACE FUNCTION public.pickup_checkout_set_charges(_order_id uuid, _commission_cents bigint, _processing_fee_cents bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE c public.pickup_checkouts%ROWTYPE; x public.order_pickup_places%ROWTYPE;
BEGIN
  SELECT * INTO c FROM public.pickup_checkouts WHERE order_id = _order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'order not found'; END IF;
  IF c.status <> 'open' OR c.expires_at < now() THEN RAISE EXCEPTION 'this checkout has ended'; END IF;
  SELECT * INTO x FROM public.order_pickup_places WHERE order_id = _order_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'the pickup place and its sales tax were not fixed before payment'; END IF;
  IF COALESCE(_commission_cents,-1) < 0 OR _commission_cents > c.merchandise_cents THEN RAISE EXCEPTION 'the commission is not valid'; END IF;
  -- The card-processing line can never be more than a card payment of this size could cost (5% + $1.00).
  IF COALESCE(_processing_fee_cents,-1) < 0 OR _processing_fee_cents > ceil((c.merchandise_cents + c.protection_fee_cents + x.tax_cents) * 0.05) + 100 THEN
    RAISE EXCEPTION 'the card-processing amount is not valid'; END IF;
  UPDATE public.pickup_checkouts SET commission_cents = _commission_cents, processing_fee_cents = _processing_fee_cents,
    seller_payout_cents = merchandise_cents - _commission_cents WHERE order_id = _order_id;
  UPDATE public.orders SET commission_amount = _commission_cents / 100.0, seller_payout_amount = (c.merchandise_cents - _commission_cents) / 100.0,
    buyer_processing_fee_cents = _processing_fee_cents WHERE id = _order_id AND payment_status <> 'paid';
  RETURN jsonb_build_object('commission_cents', _commission_cents, 'processing_fee_cents', _processing_fee_cents, 'seller_payout_cents', c.merchandise_cents - _commission_cents);
END $function$;

-- Optional, after the place and its tax are fixed and before the charges: the buyer's own Compensation Wallet credit is held
-- for this purchase. Never more than is available, never more than the price less the smallest card payment (50 cents), and
-- asking twice holds nothing twice. The credit pays part of the price; it changes neither the sales tax, the protection fee,
-- the seller's commission nor the seller's earnings.
CREATE OR REPLACE FUNCTION public.pickup_checkout_use_credit(_order_id uuid, _buyer uuid, _want_cents bigint)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE c public.pickup_checkouts%ROWTYPE; x public.order_pickup_places%ROWTYPE; _take bigint;
BEGIN
  SELECT * INTO c FROM public.pickup_checkouts WHERE order_id = _order_id FOR UPDATE;
  IF NOT FOUND OR c.buyer_id IS DISTINCT FROM _buyer THEN RAISE EXCEPTION 'order not found'; END IF;
  IF c.status <> 'open' OR c.expires_at < now() THEN RAISE EXCEPTION 'this checkout has ended'; END IF;
  SELECT * INTO x FROM public.order_pickup_places WHERE order_id = _order_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'the pickup place and its sales tax were not fixed before payment'; END IF;
  IF c.credit_applied_cents > 0 THEN RETURN c.credit_applied_cents; END IF;
  _take := public.compensation_reserve(_buyer, LEAST(GREATEST(COALESCE(_want_cents,0),0), c.merchandise_cents + c.protection_fee_cents + x.tax_cents - 50), 'pickup:' || _order_id::text);
  UPDATE public.pickup_checkouts SET credit_applied_cents = _take WHERE order_id = _order_id;
  RETURN _take;
END $function$;

-- Step 2, after the tax service answered for the seller's exact place: the full price the buyer sees before paying.
CREATE OR REPLACE FUNCTION public.pickup_checkout_price(_order_id uuid, _buyer uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE c public.pickup_checkouts%ROWTYPE; x public.order_pickup_places%ROWTYPE;
BEGIN
  SELECT * INTO c FROM public.pickup_checkouts WHERE order_id = _order_id FOR UPDATE;
  IF NOT FOUND OR c.buyer_id IS DISTINCT FROM _buyer THEN RAISE EXCEPTION 'order not found'; END IF;
  IF c.status NOT IN ('open','quoted') OR c.expires_at < now() THEN RAISE EXCEPTION 'this checkout has ended'; END IF;
  SELECT * INTO x FROM public.order_pickup_places WHERE order_id = _order_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'the pickup place and its sales tax were not fixed before payment'; END IF;
  UPDATE public.pickup_checkouts SET tax_cents = x.tax_cents, tax_reference = x.tax_reference, tax_jurisdiction = x.tax_jurisdiction,
    total_cents = merchandise_cents + protection_fee_cents + processing_fee_cents + x.tax_cents - credit_applied_cents, status = 'quoted' WHERE order_id = _order_id RETURNING * INTO c;
  UPDATE public.orders SET final_charged_total_cents = c.total_cents WHERE id = _order_id AND payment_status <> 'paid';
  RETURN jsonb_build_object('order_id', c.order_id, 'merchandise_cents', c.merchandise_cents, 'protection_fee_cents', c.protection_fee_cents, 'tax_cents', c.tax_cents,
    'processing_fee_cents', c.processing_fee_cents, 'shipping_cents', 0, 'credit_cents', c.credit_applied_cents, 'total_cents', c.total_cents, 'tax_jurisdiction', c.tax_jurisdiction, 'expires_at', c.expires_at);
END $function$;

CREATE OR REPLACE FUNCTION public.pickup_checkout_attach(_order_id uuid, _session_reference text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  UPDATE public.pickup_checkouts SET session_reference = _session_reference WHERE order_id = _order_id AND status = 'quoted' AND COALESCE(btrim(_session_reference),'') <> '';
  IF NOT FOUND THEN RAISE EXCEPTION 'this checkout has ended'; END IF;
END $function$;

-- The buyer leaves before paying: nothing was charged, the item is free again.
CREATE OR REPLACE FUNCTION public.pickup_checkout_cancel(_order_id uuid, _buyer uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE c public.pickup_checkouts%ROWTYPE;
BEGIN
  SELECT * INTO c FROM public.pickup_checkouts WHERE order_id = _order_id FOR UPDATE;
  IF NOT FOUND OR c.buyer_id IS DISTINCT FROM _buyer THEN RAISE EXCEPTION 'order not found'; END IF;
  IF c.status = 'paid' THEN RAISE EXCEPTION 'this pickup is already paid; ask for help in the Local Pickup Center'; END IF;
  IF c.status IN ('open','quoted') THEN
    UPDATE public.pickup_checkouts SET status = 'cancelled', closed_reason = 'cancelled by the buyer before payment' WHERE order_id = _order_id;
    PERFORM public.compensation_release('pickup:' || _order_id::text);
    UPDATE public.orders SET status = 'cancelled' WHERE id = _order_id AND payment_status <> 'paid';
  END IF;
  RETURN jsonb_build_object('session', c.session_reference, 'already', c.status NOT IN ('open','quoted'));
END $function$;

-- Step 3, only from server code that has confirmed the payment with the card processor. Everything happens together or not at all:
-- the order is paid, the sales tax is set apart, the protection fee enters the Verification Fund and the protected pickup begins.
-- A payment that does not match exactly is refused here with PICKUP_PAYMENT_REJECTED so the server sends the money straight back.
CREATE OR REPLACE FUNCTION public.pickup_checkout_paid(_order_id uuid, _payment_reference text, _paid_cents bigint, _currency text, _environment text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE c public.pickup_checkouts%ROWTYPE;
BEGIN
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

-- A refused payment has really gone back to the buyer in full: the checkout is closed and nothing stays on the books.
CREATE OR REPLACE FUNCTION public.pickup_checkout_returned(_order_id uuid, _payment_reference text, _refund_reference text, _reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE c public.pickup_checkouts%ROWTYPE;
BEGIN
  IF COALESCE(btrim(_refund_reference),'') = '' OR COALESCE(btrim(_payment_reference),'') = '' THEN RAISE EXCEPTION 'a refund reference is required'; END IF;
  SELECT * INTO c FROM public.pickup_checkouts WHERE order_id = _order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'order not found'; END IF;
  IF c.status = 'paid' AND c.payment_reference = _payment_reference THEN RAISE EXCEPTION 'this payment was accepted; use a refund instead'; END IF;
  IF c.status = 'returned' AND c.payment_reference = _payment_reference THEN RETURN jsonb_build_object('already', true); END IF;
  IF c.status = 'paid' THEN RETURN jsonb_build_object('already', false, 'second_payment', true); END IF;
  UPDATE public.pickup_checkouts SET status = 'returned', payment_reference = _payment_reference, closed_reason = left('payment sent back (' || _refund_reference || '): ' || COALESCE(_reason,''), 400) WHERE order_id = _order_id;
  UPDATE public.orders SET status = 'cancelled' WHERE id = _order_id AND payment_status <> 'paid';
  PERFORM public.compensation_release('pickup:' || _order_id::text);
  PERFORM public.pickup_notify(c.buyer_id, 'Your Local Pickup payment could not be accepted and was sent back in full.', '/pickup');
  RETURN jsonb_build_object('already', false);
END $function$;

CREATE OR REPLACE FUNCTION public.pickup_checkout_tax_recorded(_order_id uuid, _tax_transaction_reference text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $function$
  UPDATE public.pickup_checkouts SET tax_transaction_reference = _tax_transaction_reference
   WHERE order_id = _order_id AND status = 'paid' AND tax_transaction_reference IS NULL AND COALESCE(btrim(_tax_transaction_reference),'') <> '' $function$;

-- Recorded only after the card processor confirmed the refund. Each part (item, protection fee, sales tax) can never go back
-- for more than was paid, and returned tax leaves the tax record, not seller earnings or revenue.
-- _credit_cents is the part of this refund that returns to the buyer's Compensation Wallet instead of the card: never more than
-- the credit used, and the card never receives more than the card paid. Credit is never turned into cash.
CREATE OR REPLACE FUNCTION public.pickup_checkout_refund(_order_id uuid, _merchandise_cents bigint, _fee_cents bigint, _tax_cents bigint, _refund_reference text, _tax_reversal_reference text, _reason text, _processing_cents bigint DEFAULT 0, _credit_cents bigint DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE c public.pickup_checkouts%ROWTYPE; _sum bigint; _card_before bigint;
BEGIN
  IF COALESCE(btrim(_refund_reference),'') = '' OR COALESCE(btrim(_reason),'') = '' THEN RAISE EXCEPTION 'a refund reference and a reason are required'; END IF;
  SELECT * INTO c FROM public.pickup_checkouts WHERE order_id = _order_id FOR UPDATE;
  IF NOT FOUND OR c.status <> 'paid' THEN RAISE EXCEPTION 'this pickup was not paid'; END IF;
  IF EXISTS (SELECT 1 FROM public.pickup_checkout_refunds WHERE refund_reference = _refund_reference) THEN RETURN jsonb_build_object('already', true); END IF;
  IF COALESCE(_merchandise_cents,-1) < 0 OR COALESCE(_fee_cents,-1) < 0 OR COALESCE(_tax_cents,-1) < 0 OR COALESCE(_processing_cents,-1) < 0 OR _merchandise_cents + _fee_cents + _tax_cents + _processing_cents = 0 THEN RAISE EXCEPTION 'the refund amount is not valid'; END IF;
  IF c.refunded_merchandise_cents + _merchandise_cents > c.merchandise_cents OR c.refunded_fee_cents + _fee_cents > c.protection_fee_cents OR c.refunded_tax_cents + _tax_cents > c.tax_cents
     OR c.refunded_processing_cents + _processing_cents > c.processing_fee_cents THEN
    RAISE EXCEPTION 'a refund cannot be more than was paid'; END IF;
  _sum := _merchandise_cents + _fee_cents + _tax_cents + _processing_cents;
  IF COALESCE(_credit_cents,-1) < 0 OR _credit_cents > _sum OR c.restored_credit_cents + _credit_cents > c.credit_applied_cents THEN
    RAISE EXCEPTION 'wallet credit returned cannot be more than was used'; END IF;
  _card_before := c.refunded_merchandise_cents + c.refunded_fee_cents + c.refunded_tax_cents + c.refunded_processing_cents - c.restored_credit_cents;
  IF _card_before + _sum - _credit_cents > c.total_cents THEN RAISE EXCEPTION 'a refund cannot be more than was paid'; END IF;
  IF _credit_cents > 0 AND public.compensation_restore('pickup:' || _order_id::text, _credit_cents, 'pickup:' || _refund_reference) IS DISTINCT FROM _credit_cents THEN
    RAISE EXCEPTION 'the wallet credit could not be returned'; END IF;
  INSERT INTO public.pickup_checkout_refunds(order_id, merchandise_cents, fee_cents, tax_cents, processing_cents, credit_cents, refund_reference, tax_reversal_reference, reason)
  VALUES (_order_id, _merchandise_cents, _fee_cents, _tax_cents, _processing_cents, _credit_cents, _refund_reference, NULLIF(btrim(_tax_reversal_reference),''), btrim(_reason));
  UPDATE public.pickup_checkouts SET refunded_merchandise_cents = refunded_merchandise_cents + _merchandise_cents, refunded_fee_cents = refunded_fee_cents + _fee_cents,
    refunded_tax_cents = refunded_tax_cents + _tax_cents, refunded_processing_cents = refunded_processing_cents + _processing_cents,
    restored_credit_cents = restored_credit_cents + _credit_cents WHERE order_id = _order_id RETURNING * INTO c;
  IF _tax_cents > 0 THEN
    INSERT INTO public.pickup_tax_ledger(order_id, environment, kind, amount_cents, jurisdiction, reference, idem_key)
    VALUES (_order_id, c.environment, 'refunded', -_tax_cents, c.tax_jurisdiction, COALESCE(NULLIF(btrim(_tax_reversal_reference),''), _refund_reference), 'refunded:' || _refund_reference);
  END IF;
  UPDATE public.orders SET refunded_amount = (c.refunded_merchandise_cents + c.refunded_fee_cents + c.refunded_tax_cents + c.refunded_processing_cents) / 100.0 WHERE id = _order_id;
  PERFORM public.pickup_notify(c.buyer_id, 'A Local Pickup refund of $' || to_char(_sum / 100.0, 'FM999999990.00') || CASE
    WHEN _credit_cents = _sum THEN ' was returned to your Compensation Wallet.'
    WHEN _credit_cents > 0 THEN ' was sent back: $' || to_char((_sum - _credit_cents) / 100.0, 'FM999999990.00') || ' to your card and $' || to_char(_credit_cents / 100.0, 'FM999999990.00') || ' to your Compensation Wallet.'
    ELSE ' was sent to your card.' END, '/pickup');
  RETURN jsonb_build_object('already', false, 'refunded_total_cents', c.refunded_merchandise_cents + c.refunded_fee_cents + c.refunded_tax_cents + c.refunded_processing_cents, 'restored_credit_cents', c.restored_credit_cents);
END $function$;

-- The receipt. The buyer sees every line they paid; the seller sees the item price and status only, never the buyer's tax or fee lines.
CREATE OR REPLACE FUNCTION public.pickup_checkout_receipt(_order_id uuid, _user uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE c public.pickup_checkouts%ROWTYPE; _title text; _base jsonb;
BEGIN
  SELECT * INTO c FROM public.pickup_checkouts WHERE order_id = _order_id;
  IF NOT FOUND OR _user IS NULL OR _user NOT IN (c.buyer_id, c.seller_id) THEN RAISE EXCEPTION 'order not found'; END IF;
  SELECT title INTO _title FROM public.orders WHERE id = _order_id;
  _base := jsonb_build_object('order_id', c.order_id, 'title', _title, 'status', c.status, 'role', CASE WHEN _user = c.buyer_id THEN 'buyer' ELSE 'seller' END,
    'test', c.environment = 'sandbox', 'merchandise_cents', c.merchandise_cents, 'paid_at', c.paid_at, 'created_at', c.created_at, 'refunded_merchandise_cents', c.refunded_merchandise_cents);
  -- The seller sees their own side: commission and what they earn. Never the buyer's fee, tax or card-processing lines.
  IF _user = c.seller_id THEN RETURN _base || jsonb_build_object('commission_cents', c.commission_cents, 'seller_payout_cents', c.seller_payout_cents); END IF;
  RETURN _base || jsonb_build_object('protection_fee_cents', c.protection_fee_cents, 'tax_cents', c.tax_cents, 'processing_fee_cents', c.processing_fee_cents, 'refunded_processing_cents', c.refunded_processing_cents, 'shipping_cents', 0, 'credit_applied_cents', c.credit_applied_cents, 'restored_credit_cents', c.restored_credit_cents, 'total_cents', c.total_cents,
    'tax_jurisdiction', c.tax_jurisdiction, 'refunded_fee_cents', c.refunded_fee_cents, 'refunded_tax_cents', c.refunded_tax_cents,
    'refunded_total_cents', c.refunded_merchandise_cents + c.refunded_fee_cents + c.refunded_tax_cents + c.refunded_processing_cents, 'closed_reason', c.closed_reason, 'expires_at', c.expires_at,
    'refunds', COALESCE((SELECT jsonb_agg(jsonb_build_object('at', r.created_at, 'cents', r.merchandise_cents + r.fee_cents + r.tax_cents + r.processing_cents, 'reason', r.reason) ORDER BY r.created_at) FROM public.pickup_checkout_refunds r WHERE r.order_id = _order_id), '[]'::jsonb));
END $function$;

-- Owner view: sales tax collected, returned and still held, per payment environment. Always kept apart from earnings and revenue.
CREATE OR REPLACE FUNCTION public.pickup_tax_summary()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT COALESCE(jsonb_object_agg(environment, jsonb_build_object('collected_cents', collected, 'refunded_cents', refunded, 'held_cents', collected - refunded, 'orders', orders)), '{}'::jsonb)
  FROM (SELECT environment, COALESCE(sum(amount_cents) FILTER (WHERE kind = 'collected'),0) collected, COALESCE(-sum(amount_cents) FILTER (WHERE kind = 'refunded'),0) refunded,
          count(DISTINCT order_id) orders FROM public.pickup_tax_ledger GROUP BY environment) t $function$;


-- ───────────── Safety check-ins ─────────────
-- Run on a schedule by trusted server code (server time only, never a timer in someone's browser). For every pickup where both
-- people have arrived and the handover is not finished, asks each of them once per interval. Stops by itself when the pickup
-- is completed, cancelled, paused or its appointment is no longer confirmed.
CREATE OR REPLACE FUNCTION public.pickup_safety_prompts_due() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE s public.pickup_protection_settings%ROWTYPE; r record; u uuid; _slot integer; _n integer; _asked integer := 0;
BEGIN
  SELECT * INTO s FROM public.pickup_protection_settings;
  IF s.safety_checkin_count = 0 THEN RETURN jsonb_build_object('asked', 0); END IF;
  FOR r IN SELECT a.id, a.order_id, o.buyer_id, o.seller_id, COALESCE(o.title,'item') title,
      (SELECT max(e.created_at) FROM public.order_pickup_events e WHERE e.appointment_id = a.id AND e.kind = 'arrival' AND e.user_id IN (o.buyer_id, o.seller_id)) both_at
    FROM public.order_pickup_appointments a JOIN public.order_pickup_details d ON d.order_id = a.order_id JOIN public.orders o ON o.id = a.order_id
    JOIN public.order_pickup_handoffs h ON h.order_id = a.order_id
    WHERE a.status = 'confirmed' AND d.cancelled_at IS NULL AND d.hold_reason IS NULL AND h.picked_up_at IS NULL
      AND public.pickup_arrived(a.id, o.buyer_id) AND public.pickup_arrived(a.id, o.seller_id) LOOP
    _slot := LEAST(floor(extract(epoch FROM now() - r.both_at) / (s.safety_checkin_interval_minutes * 60))::integer, s.safety_checkin_count);
    -- Only the check-in that is due now is asked; one that was missed while the schedule was late is not sent afterwards.
    CONTINUE WHEN _slot < 1 OR now() > r.both_at + make_interval(mins => s.safety_checkin_interval_minutes * (s.safety_checkin_count + 1));
    FOREACH u IN ARRAY ARRAY[r.buyer_id, r.seller_id] LOOP
      INSERT INTO public.pickup_safety_checkins(order_id, appointment_id, user_id, source, slot) VALUES (r.order_id, r.id, u, 'timed', _slot) ON CONFLICT DO NOTHING;
      GET DIAGNOSTICS _n = ROW_COUNT;
      IF _n > 0 THEN
        _asked := _asked + 1;
        PERFORM public.pickup_notify(u, 'Safety check-in for your pickup of "' || r.title || '": is everything okay? Open Local Pickup to answer.', '/pickup');
      END IF;
    END LOOP;
  END LOOP;
  RETURN jsonb_build_object('asked', _asked);
END $function$;

-- The check-in waiting for this person's answer, if any (the newest one; older unanswered ones simply stay unanswered).
CREATE OR REPLACE FUNCTION public.pickup_safety_pending(_order_id uuid, _user uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT (SELECT jsonb_build_object('id', k.id, 'source', k.source, 'asked_at', k.asked_at)
    FROM public.pickup_safety_checkins k JOIN public.order_pickup_appointments a ON a.id = k.appointment_id AND a.status = 'confirmed'
    JOIN public.order_pickup_details d ON d.order_id = k.order_id AND d.cancelled_at IS NULL AND d.hold_reason IS NULL
    JOIN public.order_pickup_handoffs h ON h.order_id = k.order_id AND h.picked_up_at IS NULL
    WHERE k.order_id = _order_id AND k.user_id = _user AND _user IS NOT NULL AND k.answer IS NULL ORDER BY k.asked_at DESC LIMIT 1) $function$;

-- One of the six answers. It may also be given without being asked. "Can't find each other" uses the one coordination
-- extension, "I feel unsafe" starts the emergency workflow (handover and funds paused, staff told, the other person told
-- only that the appointment is paused). No answer ever assigns fault, a strike or a penalty.
CREATE OR REPLACE FUNCTION public.pickup_safety_answer(_order_id uuid, _user uuid, _answer text, _note text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE o public.orders%ROWTYPE; d public.order_pickup_details%ROWTYPE; h public.order_pickup_handoffs%ROWTYPE; a public.order_pickup_appointments%ROWTYPE;
  _other uuid; _id uuid; _extra jsonb := '{}'::jsonb; _case uuid;
BEGIN
  IF _answer IS NULL OR _answer NOT IN ('okay','ready','cant_find','more_time','merchandise_problem','unsafe') THEN RAISE EXCEPTION 'choose one of the answers'; END IF;
  SELECT * INTO o FROM public.orders WHERE id = _order_id;
  IF NOT FOUND OR _user IS NULL OR _user NOT IN (o.buyer_id, o.seller_id) THEN RAISE EXCEPTION 'order not found'; END IF;
  SELECT * INTO d FROM public.order_pickup_details WHERE order_id = _order_id;
  SELECT * INTO h FROM public.order_pickup_handoffs WHERE order_id = _order_id;
  IF d.order_id IS NULL OR d.cancelled_at IS NOT NULL OR h.picked_up_at IS NOT NULL THEN RAISE EXCEPTION 'pickup is not open'; END IF;
  SELECT * INTO a FROM public.order_pickup_appointments WHERE order_id = _order_id AND status = 'confirmed';
  IF NOT FOUND THEN RAISE EXCEPTION 'no confirmed appointment'; END IF;
  _other := CASE WHEN _user = o.buyer_id THEN o.seller_id ELSE o.buyer_id END;
  SELECT k.id INTO _id FROM public.pickup_safety_checkins k WHERE k.appointment_id = a.id AND k.user_id = _user AND k.answer IS NULL ORDER BY k.asked_at DESC LIMIT 1 FOR UPDATE;
  IF _id IS NULL THEN
    INSERT INTO public.pickup_safety_checkins(order_id, appointment_id, user_id, source, slot)
    VALUES (_order_id, a.id, _user, 'member', 1000 + (SELECT count(*) FROM public.pickup_safety_checkins k WHERE k.appointment_id = a.id AND k.user_id = _user AND k.source = 'member'))
    RETURNING id INTO _id;
  END IF;
  UPDATE public.pickup_safety_checkins SET answer = _answer, answered_at = now() WHERE id = _id;
  IF _answer = 'unsafe' THEN
    _case := public.pickup_report_unsafe(_order_id, _user, _note);
    _extra := jsonb_build_object('case', _case);
  ELSIF d.hold_reason IS NOT NULL THEN
    NULL;   -- already paused for review: the answer is kept, nothing else changes
  ELSIF _answer = 'cant_find' THEN
    _extra := jsonb_build_object('extension', CASE WHEN public.pickup_arrived(a.id, _user) THEN public.pickup_coordination_extend(_order_id, _user) ELSE jsonb_build_object('ok', false, 'reason', 'check_in_first') END);
  ELSIF _answer = 'more_time' THEN
    PERFORM public.pickup_notify(_other, 'The other person asked for a little more time at your pickup.', '/pickup');
  ELSIF _answer = 'ready' THEN
    PERFORM public.pickup_notify(_other, 'The other person is ready to complete your pickup.', '/pickup');
  END IF;
  RETURN jsonb_build_object('ok', true, 'answer', _answer, 'next', CASE _answer WHEN 'unsafe' THEN 'emergency' WHEN 'ready' THEN 'handover'
    WHEN 'merchandise_problem' THEN 'inspection' WHEN 'cant_find' THEN 'coordination' ELSE 'none' END) || _extra;
END $function$;

-- Staff view of one pickup's check-ins. A row without an answer means "not answered", nothing more.
CREATE OR REPLACE FUNCTION public.pickup_safety_history(_order_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT COALESCE(jsonb_agg(jsonb_build_object('user_id', k.user_id, 'source', k.source, 'asked_at', k.asked_at, 'answer', k.answer, 'answered_at', k.answered_at) ORDER BY k.asked_at, k.user_id), '[]'::jsonb)
  FROM public.pickup_safety_checkins k WHERE k.order_id = _order_id $function$;

-- Owner view: pickup sales by payment environment. Commission is PullBid Live's part of the item price; the card-processing
-- line is what buyers paid toward card costs; sales tax and protection fees are reported in their own records.
CREATE OR REPLACE FUNCTION public.pickup_sales_summary() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT COALESCE(jsonb_object_agg(environment, x), '{}'::jsonb) FROM (
    SELECT environment, jsonb_build_object('orders', count(*), 'merchandise_cents', sum(merchandise_cents), 'refunded_merchandise_cents', sum(refunded_merchandise_cents),
      'commission_cents', sum(commission_cents), 'seller_earnings_cents', sum(seller_payout_cents), 'processing_fee_cents', sum(processing_fee_cents),
      'refunded_processing_cents', sum(refunded_processing_cents), 'protection_fee_cents', sum(protection_fee_cents), 'refunded_fee_cents', sum(refunded_fee_cents),
      'credit_applied_cents', sum(credit_applied_cents), 'restored_credit_cents', sum(restored_credit_cents), 'card_cents', sum(total_cents)) x
    FROM public.pickup_checkouts WHERE status = 'paid' GROUP BY environment) t $function$;

-- What a seller sees about the one-time verification fee: the rule, their progress, and whether it was charged and recovered.
CREATE OR REPLACE FUNCTION public.pickup_seller_fee_status(_seller uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE s public.pickup_protection_settings%ROWTYPE; f public.seller_verification_fees%ROWTYPE; _rec bigint := 0;
BEGIN
  SELECT * INTO s FROM public.pickup_protection_settings;
  SELECT * INTO f FROM public.seller_verification_fees WHERE seller_id = _seller;
  IF FOUND THEN SELECT COALESCE(recovered_cents,0) INTO _rec FROM public.seller_debts WHERE id = f.debt_id; END IF;
  RETURN jsonb_build_object('enabled', s.enabled, 'fee_cents', s.seller_verification_fee_cents, 'threshold_cents', s.seller_verification_threshold_cents,
    'qualifying_cents', CASE WHEN f.seller_id IS NULL THEN public.pickup_seller_qualifying_cents(_seller) ELSE f.qualifying_cents END,
    'assessed', f.seller_id IS NOT NULL, 'assessed_at', f.assessed_at, 'amount_cents', f.amount_cents, 'recovered_cents', COALESCE(_rec,0));
END $function$;
-- Scheduled: sellers with a recent paid shipped sale who have not been assessed are checked once more. The fee is recorded as an
-- amount owed (never an upfront charge) the first time shipped sales reach the threshold, and never twice.
CREATE OR REPLACE FUNCTION public.pickup_assess_seller_fees_due() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE r record; _n integer := 0; _seen integer := 0;
BEGIN
  IF NOT public.pickup_programme_enabled() THEN RETURN jsonb_build_object('checked', 0, 'assessed', 0); END IF;
  FOR r IN SELECT DISTINCT o.seller_id FROM public.orders o
            WHERE o.payment_status = 'paid' AND COALESCE(o.paid_at, o.created_at) > now() - interval '3 days' AND o.seller_id IS NOT NULL
              AND NOT EXISTS (SELECT 1 FROM public.seller_verification_fees f WHERE f.seller_id = o.seller_id) LIMIT 500 LOOP
    _seen := _seen + 1;
    IF (public.assess_seller_verification_fee(r.seller_id)->>'assessed')::boolean THEN _n := _n + 1; END IF;
  END LOOP;
  RETURN jsonb_build_object('checked', _seen, 'assessed', _n);
END $function$;

-- ───────────── Nobody but the trusted server may touch any of this ─────────────
-- Nobody but the trusted server may touch any of this (written out)
ALTER TABLE public.pickup_protection_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pickup_protection_settings FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.pickup_protection_settings TO service_role;
ALTER TABLE public.pickup_protection_settings_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pickup_protection_settings_history FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.pickup_protection_settings_history TO service_role;
ALTER TABLE public.compensation_ledger ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.compensation_ledger FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.compensation_ledger TO service_role;
ALTER TABLE public.compensation_reservations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.compensation_reservations FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.compensation_reservations TO service_role;
ALTER TABLE public.compensation_prefs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.compensation_prefs FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.compensation_prefs TO service_role;
ALTER TABLE public.verification_fund_ledger ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.verification_fund_ledger FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.verification_fund_ledger TO service_role;
ALTER TABLE public.pickup_penalties ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pickup_penalties FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.pickup_penalties TO service_role;
ALTER TABLE public.pickup_penalty_collections ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pickup_penalty_collections FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.pickup_penalty_collections TO service_role;
ALTER TABLE public.seller_debts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.seller_debts FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.seller_debts TO service_role;
ALTER TABLE public.seller_debt_recoveries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.seller_debt_recoveries FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.seller_debt_recoveries TO service_role;
ALTER TABLE public.seller_verification_fees ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.seller_verification_fees FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.seller_verification_fees TO service_role;
ALTER TABLE public.pickup_strikes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pickup_strikes FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.pickup_strikes TO service_role;
ALTER TABLE public.pickup_suspensions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pickup_suspensions FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.pickup_suspensions TO service_role;
ALTER TABLE public.pickup_notices_sent ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pickup_notices_sent FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.pickup_notices_sent TO service_role;
ALTER TABLE public.pickup_area_lookup ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pickup_area_lookup FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.pickup_area_lookup TO service_role;
ALTER TABLE public.pickup_places ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pickup_places FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.pickup_places TO service_role;
ALTER TABLE public.listing_pickup_options ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.listing_pickup_options FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.listing_pickup_options TO service_role;
ALTER TABLE public.order_pickup_places ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.order_pickup_places FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.order_pickup_places TO service_role;
ALTER TABLE public.pickup_reschedule_grants ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pickup_reschedule_grants FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.pickup_reschedule_grants TO service_role;
ALTER TABLE public.pickup_identity_status ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pickup_identity_status FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.pickup_identity_status TO service_role;
ALTER TABLE public.pickup_identity_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pickup_identity_events FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.pickup_identity_events TO service_role;
ALTER TABLE public.order_pickup_details ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.order_pickup_details FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.order_pickup_details TO service_role;
ALTER TABLE public.order_pickup_appointments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.order_pickup_appointments FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.order_pickup_appointments TO service_role;
ALTER TABLE public.order_pickup_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.order_pickup_events FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.order_pickup_events TO service_role;
ALTER TABLE public.order_pickup_cases ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.order_pickup_cases FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.order_pickup_cases TO service_role;
ALTER TABLE public.pickup_checkouts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pickup_checkouts FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.pickup_checkouts TO service_role;
ALTER TABLE public.pickup_checkout_refunds ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pickup_checkout_refunds FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.pickup_checkout_refunds TO service_role;
ALTER TABLE public.pickup_tax_ledger ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pickup_tax_ledger FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.pickup_tax_ledger TO service_role;
ALTER TABLE public.pickup_safety_checkins ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pickup_safety_checkins FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.pickup_safety_checkins TO service_role;
REVOKE ALL ON FUNCTION public.assess_seller_verification_fee(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.assess_seller_verification_fee(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.compensation_balance(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.compensation_balance(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.compensation_credit(uuid,bigint,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.compensation_credit(uuid,bigint,text,text,text) TO service_role;
REVOKE ALL ON FUNCTION public.compensation_release(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.compensation_release(text) TO service_role;
REVOKE ALL ON FUNCTION public.compensation_reserve(uuid,bigint,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.compensation_reserve(uuid,bigint,text) TO service_role;
REVOKE ALL ON FUNCTION public.compensation_restore(text,bigint,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.compensation_restore(text,bigint,text) TO service_role;
REVOKE ALL ON FUNCTION public.compensation_settle(text,bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.compensation_settle(text,bigint) TO service_role;
REVOKE ALL ON FUNCTION public.confirm_pickup_handoff(uuid,uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_pickup_handoff(uuid,uuid,text) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_accept_item(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_accept_item(uuid,uuid) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_add_strike(uuid,uuid,uuid,uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_add_strike(uuid,uuid,uuid,uuid,text) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_agree_extension(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_agree_extension(uuid,uuid) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_answer_appointment(uuid,uuid,boolean,double precision,double precision,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_answer_appointment(uuid,uuid,boolean,double precision,double precision,text) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_append_only() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_append_only() TO service_role;
REVOKE ALL ON FUNCTION public.pickup_area_find(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_area_find(text) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_arrived(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_arrived(uuid,uuid) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_assess_seller_fees_due() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_assess_seller_fees_due() TO service_role;
REVOKE ALL ON FUNCTION public.pickup_begin(uuid,bigint,bigint,text,timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_begin(uuid,bigint,bigint,text,timestamptz) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_buyer_refund_recorded(uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_buyer_refund_recorded(uuid,text) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_check_in(uuid,uuid,double precision,double precision,numeric,timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_check_in(uuid,uuid,double precision,double precision,numeric,timestamptz) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_checkout_attach(uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_checkout_attach(uuid,text) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_checkout_cancel(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_checkout_cancel(uuid,uuid) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_checkout_expire_due(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_checkout_expire_due(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_checkout_open(uuid,uuid,bigint,bigint,text,text,timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_checkout_open(uuid,uuid,bigint,bigint,text,text,timestamptz) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_checkout_paid(uuid,text,bigint,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_checkout_paid(uuid,text,bigint,text,text) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_checkout_price(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_checkout_price(uuid,uuid) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_checkout_receipt(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_checkout_receipt(uuid,uuid) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_checkout_refund(uuid,bigint,bigint,bigint,text,text,text,bigint,bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_checkout_refund(uuid,bigint,bigint,bigint,text,text,text,bigint,bigint) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_checkout_returned(uuid,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_checkout_returned(uuid,text,text,text) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_checkout_set_charges(uuid,bigint,bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_checkout_set_charges(uuid,bigint,bigint) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_checkout_tax_recorded(uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_checkout_tax_recorded(uuid,text) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_checkout_use_credit(uuid,uuid,bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_checkout_use_credit(uuid,uuid,bigint) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_coordination_extend(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_coordination_extend(uuid,uuid) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_decide_case(uuid,uuid,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_decide_case(uuid,uuid,text,text) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_distance_ft(double precision,double precision,double precision,double precision) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_distance_ft(double precision,double precision,double precision,double precision) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_finance_overview() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_finance_overview() TO service_role;
REVOKE ALL ON FUNCTION public.pickup_grant_reschedule(uuid,uuid,uuid,text,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_grant_reschedule(uuid,uuid,uuid,text,boolean) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_handoff_status(uuid,uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_handoff_status(uuid,uuid[]) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_handover_blockers(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_handover_blockers(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_identity_reason(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_identity_reason(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_identity_valid(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_identity_valid(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_identity_verified(uuid,date,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_identity_verified(uuid,date,text,text) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_listing_public(uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_listing_public(uuid[]) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_listing_set(uuid,uuid,text,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_listing_set(uuid,uuid,text,uuid) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_listing_tax_place(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_listing_tax_place(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_live_checked(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_live_checked(uuid,uuid) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_location_update(uuid,uuid,double precision,double precision,numeric,timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_location_update(uuid,uuid,double precision,double precision,numeric,timestamptz) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_lock_place(uuid,uuid,bigint,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_lock_place(uuid,uuid,bigint,text,text,text) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_meeting_address(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_meeting_address(uuid,uuid) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_nearby(double precision,double precision,integer,integer,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_nearby(double precision,double precision,integer,integer,integer) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_no_show_penalty_cents(bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_no_show_penalty_cents(bigint) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_notice_once(text,uuid,uuid,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_notice_once(text,uuid,uuid,text,text,text) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_notify(uuid,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_notify(uuid,text,text) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_notify_staff(text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_notify_staff(text,text) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_open_case(uuid,uuid,text,uuid,uuid,text,text,integer,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_open_case(uuid,uuid,text,uuid,uuid,text,text,integer,text) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_penalty_collect(uuid,bigint,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_penalty_collect(uuid,bigint,text) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_place_archive(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_place_archive(uuid,uuid) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_place_save(uuid,uuid,text,text,text,text,text,text,double precision,double precision,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_place_save(uuid,uuid,text,text,text,text,text,text,double precision,double precision,text) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_programme_enabled() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_programme_enabled() TO service_role;
REVOKE ALL ON FUNCTION public.pickup_propose_appointment(uuid,uuid,timestamptz,double precision,double precision,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_propose_appointment(uuid,uuid,timestamptz,double precision,double precision,text) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_protection_fee_cents(bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_protection_fee_cents(bigint) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_record_liveness(uuid,uuid,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_record_liveness(uuid,uuid,text,text) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_recover_debts_due() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_recover_debts_due() TO service_role;
REVOKE ALL ON FUNCTION public.pickup_reject_item(uuid,uuid,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_reject_item(uuid,uuid,text,text) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_report_no_show(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_report_no_show(uuid,uuid) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_report_unsafe(uuid,uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_report_unsafe(uuid,uuid,text) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_require_reverification(uuid,uuid,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_require_reverification(uuid,uuid,text,text) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_reschedule_basis(uuid,uuid,boolean,timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_reschedule_basis(uuid,uuid,boolean,timestamptz) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_respond_case(uuid,uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_respond_case(uuid,uuid,text) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_review_suspension(uuid,uuid,boolean,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_review_suspension(uuid,uuid,boolean,text) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_safety_answer(uuid,uuid,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_safety_answer(uuid,uuid,text,text) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_safety_history(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_safety_history(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_safety_pending(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_safety_pending(uuid,uuid) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_safety_prompts_due() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_safety_prompts_due() TO service_role;
REVOKE ALL ON FUNCTION public.pickup_sales_summary() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_sales_summary() TO service_role;
REVOKE ALL ON FUNCTION public.pickup_seller_fee_status(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_seller_fee_status(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_seller_qualifying_cents(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_seller_qualifying_cents(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_send_due_reminders() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_send_due_reminders() TO service_role;
REVOKE ALL ON FUNCTION public.pickup_settle_debt_from_available(uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_settle_debt_from_available(uuid,text) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_suspended(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_suspended(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.pickup_sweep_overdue() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_sweep_overdue() TO service_role;
REVOKE ALL ON FUNCTION public.pickup_tax_summary() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_tax_summary() TO service_role;
REVOKE ALL ON FUNCTION public.pickup_window_close(public.order_pickup_appointments) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_window_close(public.order_pickup_appointments) TO service_role;
REVOKE ALL ON FUNCTION public.recover_seller_debt(uuid,bigint,uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.recover_seller_debt(uuid,bigint,uuid,text) TO service_role;
REVOKE ALL ON FUNCTION public.seller_debt_add(uuid,text,bigint,uuid,uuid,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.seller_debt_add(uuid,text,bigint,uuid,uuid,text,text) TO service_role;
REVOKE ALL ON FUNCTION public.seller_debt_balance(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.seller_debt_balance(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.seller_withdrawal_allowed(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.seller_withdrawal_allowed(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.set_pickup_protection_settings(uuid,jsonb,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_pickup_protection_settings(uuid,jsonb,text) TO service_role;
REVOKE ALL ON FUNCTION public.verification_fund_add(text,bigint,uuid,uuid,text,uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verification_fund_add(text,bigint,uuid,uuid,text,uuid,text) TO service_role;
REVOKE ALL ON FUNCTION public.verification_fund_record_outflow(uuid,text,bigint,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verification_fund_record_outflow(uuid,text,bigint,text,text) TO service_role;

