-- REVIEW CANDIDATE ONLY. PullBid Live Protection Reserve (items 11 and 12).
-- Funded only from PullBid Live's own earned commission (platform_revenue kind 'marketplace_commission').
-- It never changes what a buyer pays or what a seller earns. Two balances are kept apart on purpose:
--   accrued = what the rules say the reserve should hold;  funded = company money the Owner confirmed was
--   actually moved into the reserve account. Money can only be used out of the FUNDED balance, so the reserve
--   is never just a number on a screen. Nothing is counted for sales before the Owner switches it on.
CREATE TABLE public.protection_reserve_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  allocation_bps integer NOT NULL DEFAULT 1000 CHECK (allocation_bps BETWEEN 0 AND 10000),   -- 1000 = 10%
  active_from timestamptz,                                                                     -- NULL = not switched on
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid);
INSERT INTO public.protection_reserve_settings DEFAULT VALUES;
CREATE TABLE public.protection_reserve_settings_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), changed_at timestamptz NOT NULL DEFAULT now(), changed_by uuid NOT NULL,
  old_bps integer, new_bps integer, old_active_from timestamptz, new_active_from timestamptz, reason text NOT NULL);
CREATE TABLE public.protection_reserve_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  entry_kind text NOT NULL CHECK (entry_kind IN ('contribution', 'contribution_reversal', 'use', 'adjustment', 'funding')),
  category text CHECK (category IS NULL OR category IN ('fraud', 'chargeback', 'refund', 'protection_program', 'other')),
  accrued_cents bigint NOT NULL DEFAULT 0,      -- change to what the reserve should hold
  funded_cents bigint NOT NULL DEFAULT 0,       -- change to company money actually in the reserve account
  allocation_bps integer,
  source_revenue_id uuid,                       -- the commission entry this came from
  order_id uuid, reference text, note text, created_by uuid,
  CHECK ((entry_kind = 'contribution' AND accrued_cents >= 0 AND funded_cents = 0)
      OR (entry_kind = 'contribution_reversal' AND accrued_cents <= 0 AND funded_cents = 0)
      OR (entry_kind = 'use' AND accrued_cents < 0 AND funded_cents = accrued_cents AND category IS NOT NULL)
      OR (entry_kind = 'adjustment' AND funded_cents = 0 AND note IS NOT NULL)
      OR (entry_kind = 'funding' AND accrued_cents = 0 AND funded_cents <> 0 AND reference IS NOT NULL)));
CREATE UNIQUE INDEX protection_reserve_one_entry_per_commission ON public.protection_reserve_ledger (source_revenue_id) WHERE source_revenue_id IS NOT NULL;
CREATE INDEX protection_reserve_ledger_time ON public.protection_reserve_ledger (created_at DESC);
REVOKE ALL ON public.protection_reserve_settings, public.protection_reserve_settings_history, public.protection_reserve_ledger FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.protection_reserve_settings, public.protection_reserve_settings_history, public.protection_reserve_ledger TO service_role;
ALTER TABLE public.protection_reserve_settings ENABLE ROW LEVEL SECURITY; ALTER TABLE public.protection_reserve_settings FORCE ROW LEVEL SECURITY;
ALTER TABLE public.protection_reserve_settings_history ENABLE ROW LEVEL SECURITY; ALTER TABLE public.protection_reserve_settings_history FORCE ROW LEVEL SECURITY;
ALTER TABLE public.protection_reserve_ledger ENABLE ROW LEVEL SECURITY; ALTER TABLE public.protection_reserve_ledger FORCE ROW LEVEL SECURITY;
-- No browser rules: admins, moderators, support and members cannot read or write any of it. The Owner uses the functions below.

-- The record is permanent: no entry is ever changed or removed, by anyone.
CREATE FUNCTION public.protection_reserve_block_change() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN RAISE EXCEPTION 'protection reserve records are permanent' USING ERRCODE = '42501'; END $$;
CREATE TRIGGER trg_protection_reserve_ledger_permanent BEFORE UPDATE OR DELETE ON public.protection_reserve_ledger FOR EACH ROW EXECUTE FUNCTION public.protection_reserve_block_change();
CREATE TRIGGER trg_protection_reserve_history_permanent BEFORE UPDATE OR DELETE ON public.protection_reserve_settings_history FOR EACH ROW EXECUTE FUNCTION public.protection_reserve_block_change();

-- One commission entry -> at most one reserve entry, however many times this runs.
CREATE FUNCTION public.protection_reserve_record(_revenue_id uuid) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r public.platform_revenue; s public.protection_reserve_settings; cents bigint; bps integer;
BEGIN
  SELECT * INTO r FROM public.platform_revenue WHERE id = _revenue_id;
  IF NOT FOUND OR r.kind::text <> 'marketplace_commission' OR r.amount_cents = 0 THEN RETURN 0; END IF;
  SELECT * INTO s FROM public.protection_reserve_settings WHERE id;
  IF NOT FOUND OR s.active_from IS NULL OR r.created_at < s.active_from THEN RETURN 0; END IF;   -- never invents history
  IF r.amount_cents > 0 THEN
    bps := s.allocation_bps; cents := round(r.amount_cents * bps / 10000.0);
    INSERT INTO public.protection_reserve_ledger(entry_kind, accrued_cents, allocation_bps, source_revenue_id, order_id, created_at)
      VALUES ('contribution', cents, bps, r.id, r.order_id, r.created_at) ON CONFLICT DO NOTHING;
  ELSE
    -- Commission given back (refund, reversal, adjustment): give back the same share that was set aside for that order.
    SELECT l.allocation_bps INTO bps FROM public.protection_reserve_ledger l
      WHERE l.entry_kind = 'contribution' AND l.order_id IS NOT DISTINCT FROM r.order_id AND r.order_id IS NOT NULL ORDER BY l.created_at DESC LIMIT 1;
    IF bps IS NULL THEN RETURN 0; END IF;                       -- nothing was set aside for it, so nothing comes back
    cents := round(r.amount_cents * bps / 10000.0);
    INSERT INTO public.protection_reserve_ledger(entry_kind, accrued_cents, allocation_bps, source_revenue_id, order_id, created_at)
      VALUES ('contribution_reversal', cents, bps, r.id, r.order_id, r.created_at) ON CONFLICT DO NOTHING;
  END IF;
  RETURN cents;
END $$;
REVOKE ALL ON FUNCTION public.protection_reserve_record(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.protection_reserve_record(uuid) TO service_role;

-- Runs with every commission entry. A problem here never blocks a payment from settling: the entry is then
-- picked up by the Owner's reconciliation (owner_reserve_reconcile) instead.
CREATE FUNCTION public.protection_reserve_on_revenue() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  BEGIN PERFORM public.protection_reserve_record(NEW.id); EXCEPTION WHEN OTHERS THEN NULL; END;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.protection_reserve_on_revenue() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER zz_protection_reserve_on_revenue AFTER INSERT ON public.platform_revenue
  FOR EACH ROW WHEN (NEW.kind::text = 'marketplace_commission') EXECUTE FUNCTION public.protection_reserve_on_revenue();

CREATE FUNCTION public.owner_reserve_overview() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE s public.protection_reserve_settings; out jsonb;
BEGIN
  PERFORM public._assert_owner();
  SELECT * INTO s FROM public.protection_reserve_settings WHERE id;
  SELECT jsonb_build_object(
    'allocation_bps', s.allocation_bps, 'active_from', s.active_from,
    'accrued_cents', coalesce(sum(l.accrued_cents), 0),
    'funded_cents', coalesce(sum(l.funded_cents), 0),
    'not_yet_funded_cents', greatest(0, coalesce(sum(l.accrued_cents), 0) - coalesce(sum(l.funded_cents), 0)),
    'lifetime_contributions_cents', coalesce(sum(l.accrued_cents) FILTER (WHERE l.entry_kind IN ('contribution', 'contribution_reversal')), 0),
    'lifetime_used_cents', coalesce(-sum(l.accrued_cents) FILTER (WHERE l.entry_kind = 'use'), 0),
    'contributions_today_cents', coalesce(sum(l.accrued_cents) FILTER (WHERE l.entry_kind IN ('contribution', 'contribution_reversal') AND l.created_at >= date_trunc('day', now() AT TIME ZONE 'America/New_York') AT TIME ZONE 'America/New_York'), 0),
    'contributions_week_cents', coalesce(sum(l.accrued_cents) FILTER (WHERE l.entry_kind IN ('contribution', 'contribution_reversal') AND l.created_at >= date_trunc('week', now() AT TIME ZONE 'America/New_York') AT TIME ZONE 'America/New_York'), 0),
    'contributions_month_cents', coalesce(sum(l.accrued_cents) FILTER (WHERE l.entry_kind IN ('contribution', 'contribution_reversal') AND l.created_at >= date_trunc('month', now() AT TIME ZONE 'America/New_York') AT TIME ZONE 'America/New_York'), 0),
    'contributions_year_cents', coalesce(sum(l.accrued_cents) FILTER (WHERE l.entry_kind IN ('contribution', 'contribution_reversal') AND l.created_at >= date_trunc('year', now() AT TIME ZONE 'America/New_York') AT TIME ZONE 'America/New_York'), 0),
    'used_refund_cents', coalesce(-sum(l.accrued_cents) FILTER (WHERE l.entry_kind = 'use' AND l.category = 'refund'), 0),
    'used_chargeback_cents', coalesce(-sum(l.accrued_cents) FILTER (WHERE l.entry_kind = 'use' AND l.category = 'chargeback'), 0),
    'used_fraud_cents', coalesce(-sum(l.accrued_cents) FILTER (WHERE l.entry_kind = 'use' AND l.category = 'fraud'), 0),
    'used_protection_program_cents', coalesce(-sum(l.accrued_cents) FILTER (WHERE l.entry_kind = 'use' AND l.category = 'protection_program'), 0),
    'used_other_cents', coalesce(-sum(l.accrued_cents) FILTER (WHERE l.entry_kind = 'use' AND l.category = 'other'), 0),
    'entries', count(l.id)) INTO out FROM public.protection_reserve_ledger l;
  RETURN out || jsonb_build_object('commission_entries_missing', (
    SELECT count(*) FROM public.platform_revenue r WHERE r.kind::text = 'marketplace_commission' AND r.amount_cents > 0 AND s.active_from IS NOT NULL AND r.created_at >= s.active_from
      AND NOT EXISTS (SELECT 1 FROM public.protection_reserve_ledger l WHERE l.source_revenue_id = r.id)));
END $$;

CREATE FUNCTION public.owner_reserve_entries(_limit integer DEFAULT 100, _before timestamptz DEFAULT NULL)
RETURNS SETOF public.protection_reserve_ledger LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public._assert_owner();
  RETURN QUERY SELECT l.* FROM public.protection_reserve_ledger l WHERE _before IS NULL OR l.created_at < _before
    ORDER BY l.created_at DESC, l.id LIMIT least(greatest(coalesce(_limit, 100), 1), 5000);
END $$;

CREATE FUNCTION public.owner_reserve_settings_history() RETURNS SETOF public.protection_reserve_settings_history
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN PERFORM public._assert_owner(); RETURN QUERY SELECT h.* FROM public.protection_reserve_settings_history h ORDER BY h.changed_at DESC LIMIT 500; END $$;

-- Change the share of commission set aside (applies to future sales only), and switch the reserve on.
CREATE FUNCTION public.owner_reserve_set_allocation(_bps integer, _reason text, _switch_on boolean DEFAULT false) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE s public.protection_reserve_settings; new_from timestamptz;
BEGIN
  PERFORM public._assert_owner();
  IF _bps IS NULL OR _bps < 0 OR _bps > 10000 THEN RAISE EXCEPTION 'allocation must be between 0%% and 100%%'; END IF;
  IF coalesce(btrim(_reason), '') = '' THEN RAISE EXCEPTION 'a reason is required'; END IF;
  SELECT * INTO s FROM public.protection_reserve_settings WHERE id FOR UPDATE;
  new_from := CASE WHEN s.active_from IS NULL AND _switch_on THEN now() ELSE s.active_from END;
  UPDATE public.protection_reserve_settings SET allocation_bps = _bps, active_from = new_from, updated_at = now(), updated_by = auth.uid() WHERE id;
  INSERT INTO public.protection_reserve_settings_history(changed_by, old_bps, new_bps, old_active_from, new_active_from, reason)
    VALUES (auth.uid(), s.allocation_bps, _bps, s.active_from, new_from, left(_reason, 500));
  RETURN jsonb_build_object('allocation_bps', _bps, 'active_from', new_from);
END $$;

-- The Owner confirms company money was actually moved into (or out of) the reserve account.
CREATE FUNCTION public.owner_reserve_record_funding(_amount_cents bigint, _reference text, _note text DEFAULT NULL) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE funded bigint; new_id uuid;
BEGIN
  PERFORM public._assert_owner();
  IF _amount_cents IS NULL OR _amount_cents = 0 THEN RAISE EXCEPTION 'amount required'; END IF;
  IF coalesce(btrim(_reference), '') = '' THEN RAISE EXCEPTION 'a bank or transfer reference is required'; END IF;
  PERFORM 1 FROM public.protection_reserve_settings WHERE id FOR UPDATE;      -- one money movement at a time
  SELECT coalesce(sum(funded_cents), 0) INTO funded FROM public.protection_reserve_ledger;
  IF funded + _amount_cents < 0 THEN RAISE EXCEPTION 'cannot take out more than the reserve holds'; END IF;
  INSERT INTO public.protection_reserve_ledger(entry_kind, funded_cents, reference, note, created_by)
    VALUES ('funding', _amount_cents, left(_reference, 200), left(_note, 500), auth.uid()) RETURNING id INTO new_id;
  RETURN new_id;
END $$;

-- Pay an eligible loss out of the reserve. Refused when the funded balance does not cover it.
CREATE FUNCTION public.owner_reserve_record_use(_category text, _amount_cents bigint, _order_id uuid, _note text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE funded bigint; new_id uuid;
BEGIN
  PERFORM public._assert_owner();
  IF _amount_cents IS NULL OR _amount_cents <= 0 THEN RAISE EXCEPTION 'amount must be above zero'; END IF;
  IF coalesce(btrim(_note), '') = '' THEN RAISE EXCEPTION 'a note describing the loss is required'; END IF;
  PERFORM 1 FROM public.protection_reserve_settings WHERE id FOR UPDATE;
  SELECT coalesce(sum(funded_cents), 0) INTO funded FROM public.protection_reserve_ledger;
  IF funded < _amount_cents THEN RAISE EXCEPTION 'the funded reserve (% cents) does not cover this (% cents)', funded, _amount_cents; END IF;
  INSERT INTO public.protection_reserve_ledger(entry_kind, category, accrued_cents, funded_cents, order_id, note, created_by)
    VALUES ('use', _category, -_amount_cents, -_amount_cents, _order_id, left(_note, 500), auth.uid()) RETURNING id INTO new_id;
  RETURN new_id;
END $$;

CREATE FUNCTION public.owner_reserve_adjust(_amount_cents bigint, _note text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE new_id uuid;
BEGIN
  PERFORM public._assert_owner();
  IF _amount_cents IS NULL OR _amount_cents = 0 THEN RAISE EXCEPTION 'amount required'; END IF;
  IF coalesce(btrim(_note), '') = '' THEN RAISE EXCEPTION 'a note is required'; END IF;
  INSERT INTO public.protection_reserve_ledger(entry_kind, accrued_cents, note, created_by) VALUES ('adjustment', _amount_cents, left(_note, 500), auth.uid()) RETURNING id INTO new_id;
  RETURN new_id;
END $$;

-- Picks up any commission entry since switch-on that has no reserve entry yet. Safe to run any number of times.
CREATE FUNCTION public.owner_reserve_reconcile() RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r record; n integer := 0;
BEGIN
  PERFORM public._assert_owner();
  FOR r IN SELECT pr.id FROM public.platform_revenue pr, public.protection_reserve_settings s
            WHERE s.id AND s.active_from IS NOT NULL AND pr.kind::text = 'marketplace_commission' AND pr.amount_cents <> 0 AND pr.created_at >= s.active_from
              AND NOT EXISTS (SELECT 1 FROM public.protection_reserve_ledger l WHERE l.source_revenue_id = pr.id) ORDER BY pr.created_at LOOP
    IF public.protection_reserve_record(r.id) <> 0 THEN n := n + 1; END IF;
  END LOOP;
  RETURN n;
END $$;
DO $$ DECLARE f text; BEGIN
  FOREACH f IN ARRAY ARRAY['owner_reserve_overview()', 'owner_reserve_entries(integer, timestamptz)', 'owner_reserve_settings_history()',
    'owner_reserve_set_allocation(integer, text, boolean)', 'owner_reserve_record_funding(bigint, text, text)',
    'owner_reserve_record_use(text, bigint, uuid, text)', 'owner_reserve_adjust(bigint, text)', 'owner_reserve_reconcile()'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO authenticated, service_role', f);   -- each one checks the Owner role itself
  END LOOP;
END $$;
