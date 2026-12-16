-- Founder Program (consolidated; Owner-approved for the draft Dec 12 2026). DEFAULT OFF.
-- Adds records and service-only steps. Nothing here charges, pays or transfers money; every money figure is a ledger line.
-- Fixed by this file (not settings): 1,000 spots, Diamond 1-100 / Gold 101-500 / Silver 501-1000, 10% / 7.5% / 5% of the
-- commission PullBid Live finally keeps, and at most 10% of that commission per sale across founders and company savings.

-- ---------- settings ----------
CREATE TABLE public.founder_program_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  enrollment_open boolean NOT NULL DEFAULT false,
  opened_at timestamptz,
  referrals_enabled boolean NOT NULL DEFAULT false,
  earnings_enabled boolean NOT NULL DEFAULT false,
  payouts_enabled boolean NOT NULL DEFAULT false,
  spins_enabled boolean NOT NULL DEFAULT false,
  seller_bonus_enabled boolean NOT NULL DEFAULT false,
  buyer_credit_enabled boolean NOT NULL DEFAULT false,
  monthly_cap_cents bigint NOT NULL DEFAULT 50000 CHECK (monthly_cap_cents >= 0),
  withdrawal_min_cents bigint NOT NULL DEFAULT 2500 CHECK (withdrawal_min_cents >= 0),
  hold_days integer NOT NULL DEFAULT 30 CHECK (hold_days >= 30),
  qualify_referrals integer NOT NULL DEFAULT 5 CHECK (qualify_referrals >= 1),
  qualify_purchasers integer NOT NULL DEFAULT 2 CHECK (qualify_purchasers >= 0),
  qualify_sellers integer NOT NULL DEFAULT 2 CHECK (qualify_sellers >= 1),
  qualify_sales_cents bigint NOT NULL DEFAULT 250000 CHECK (qualify_sales_cents >= 1),
  conversion_days integer NOT NULL DEFAULT 90 CHECK (conversion_days >= 30),
  referral_expiry_days integer NOT NULL DEFAULT 120 CHECK (referral_expiry_days >= 30),
  attribution_window_days integer NOT NULL DEFAULT 30 CHECK (attribution_window_days >= 1),
  termination_notice_days integer NOT NULL DEFAULT 30 CHECK (termination_notice_days >= 30),
  agreement_notice_days integer NOT NULL DEFAULT 30 CHECK (agreement_notice_days >= 30),
  emergency_floor_cents bigint NOT NULL DEFAULT 0 CHECK (emergency_floor_cents >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  update_reason text
);
INSERT INTO public.founder_program_settings (id) VALUES (true);

CREATE TABLE public.founder_program_settings_history (
  id bigserial PRIMARY KEY, changed_at timestamptz NOT NULL DEFAULT now(), changed_by uuid, reason text,
  before jsonb NOT NULL, after jsonb NOT NULL
);

-- ---------- founders ----------
CREATE TABLE public.founders (
  user_id uuid PRIMARY KEY,                       -- deliberately no cascade: the record outlives the account
  founder_no integer NOT NULL UNIQUE CHECK (founder_no BETWEEN 1 AND 1000),
  tier text NOT NULL CHECK (tier IN ('diamond','gold','silver')),
  joined_at timestamptz NOT NULL DEFAULT now(),
  referral_code text NOT NULL UNIQUE,
  identity_keys text[] NOT NULL DEFAULT '{}',
  linked_user_ids uuid[] NOT NULL DEFAULT '{}',
  username_at_join text,
  financial_status text NOT NULL DEFAULT 'active' CHECK (financial_status IN ('active','grace','suspended','final_warning','terminated','fraud_hold')),
  status_since timestamptz NOT NULL DEFAULT now(),
  ineligible_since timestamptz,
  ineligible_reason text,
  failed_months integer NOT NULL DEFAULT 0,
  termination_notice_at timestamptz,
  termination_effective_at timestamptz,
  last_conversion_at timestamptz,
  spins_granted integer NOT NULL DEFAULT 0,
  recognition_revoked_at timestamptz,
  recognition_revoked_reason text,
  identity_verified_at timestamptz,
  tax_status text NOT NULL DEFAULT 'not_collected' CHECK (tax_status IN ('not_collected','collected','verified')),
  payout_verified_at timestamptz,
  account_closed_at timestamptz,
  CHECK (tier = CASE WHEN founder_no <= 100 THEN 'diamond' WHEN founder_no <= 500 THEN 'gold' ELSE 'silver' END)
);
CREATE INDEX founders_keys_idx ON public.founders USING gin (identity_keys);

CREATE TABLE public.founder_status_events (
  id bigserial PRIMARY KEY, founder_id uuid NOT NULL, from_status text, to_status text NOT NULL,
  effective_at timestamptz NOT NULL, reason text NOT NULL, month date, actor_id uuid, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX founder_status_events_idx ON public.founder_status_events (founder_id, effective_at, id);

CREATE TABLE public.founder_monthly_results (
  founder_id uuid NOT NULL, month date NOT NULL,
  new_referrals integer NOT NULL, purchasers integer NOT NULL, sellers integer NOT NULL, sales_cents bigint NOT NULL,
  converted_recently boolean NOT NULL, qualified boolean NOT NULL,
  status_before text NOT NULL, status_after text NOT NULL, evaluated_at timestamptz NOT NULL, effective_at timestamptz NOT NULL,
  PRIMARY KEY (founder_id, month)
);

-- ---------- referrals: one referrer per member, first valid one, never reassigned ----------
CREATE TABLE public.founder_referrals (
  referred_user_id uuid PRIMARY KEY,
  founder_id uuid NOT NULL REFERENCES public.founders(user_id),
  attributed_at timestamptz NOT NULL DEFAULT now(),
  identity_keys text[] NOT NULL DEFAULT '{}',
  username_at_attribution text,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','void_fraud','void_related')),
  voided_at timestamptz, void_reason text,
  first_purchase_at timestamptz, last_purchase_at timestamptz,
  first_sale_at timestamptz, last_sale_at timestamptz, first_sale_completed_at timestamptz,
  buyer_warn_stage integer NOT NULL DEFAULT 0, seller_warn_stage integer NOT NULL DEFAULT 0,
  buyer_expired_at timestamptz, seller_expired_at timestamptz,
  CHECK (referred_user_id <> founder_id)
);
CREATE INDEX founder_referrals_founder_idx ON public.founder_referrals (founder_id, attributed_at);
CREATE INDEX founder_referrals_keys_idx ON public.founder_referrals USING gin (identity_keys);

-- ---------- one row per sale that involves an attributed buyer or seller ----------
CREATE TABLE public.founder_sale_allocations (
  order_id uuid PRIMARY KEY,
  paid_at timestamptz NOT NULL, month date NOT NULL,
  buyer_id uuid NOT NULL, seller_id uuid NOT NULL, stream_id uuid, order_number text,
  channel_eligible boolean NOT NULL, ineligible_reason text,
  merch_cents bigint NOT NULL DEFAULT 0,
  commission_at_payment_cents bigint NOT NULL DEFAULT 0,
  final_commission_cents bigint NOT NULL DEFAULT 0,
  buyer_founder_id uuid, buyer_state text NOT NULL DEFAULT 'none', buyer_bps integer NOT NULL DEFAULT 0, buyer_divisor integer NOT NULL DEFAULT 1,
  buyer_agreement_version integer, buyer_founder_cents bigint NOT NULL DEFAULT 0, buyer_company_cents bigint NOT NULL DEFAULT 0,
  seller_founder_id uuid, seller_state text NOT NULL DEFAULT 'none', seller_bps integer NOT NULL DEFAULT 0, seller_divisor integer NOT NULL DEFAULT 1,
  seller_agreement_version integer, seller_founder_cents bigint NOT NULL DEFAULT 0, seller_company_cents bigint NOT NULL DEFAULT 0,
  state text NOT NULL DEFAULT 'provisional' CHECK (state IN ('provisional','reconciled','reversed')),
  delivered_at timestamptz, reconciled_at timestamptz, release_at timestamptz, released_at timestamptz,
  revision integer NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (buyer_state IN ('none','eligible','expired_referral','founder_ineligible','same_founder','excluded_void','excluded_related')),
  CHECK (seller_state IN ('none','eligible','expired_referral','founder_ineligible','excluded_void','excluded_related')),
  CHECK (buyer_founder_cents >= 0 AND buyer_company_cents >= 0 AND seller_founder_cents >= 0 AND seller_company_cents >= 0),
  -- never more than 10% of the commission finally kept, founders and company savings together
  CHECK (buyer_founder_cents + buyer_company_cents + seller_founder_cents + seller_company_cents <= final_commission_cents / 10)
);
CREATE INDEX founder_sale_alloc_bf ON public.founder_sale_allocations (buyer_founder_id, month);
CREATE INDEX founder_sale_alloc_sf ON public.founder_sale_allocations (seller_founder_id, month);
CREATE INDEX founder_sale_alloc_release ON public.founder_sale_allocations (state, release_at) WHERE released_at IS NULL;
CREATE INDEX founder_sale_alloc_buyer ON public.founder_sale_allocations (buyer_id);
CREATE INDEX founder_sale_alloc_seller ON public.founder_sale_allocations (seller_id);

-- ---------- append-only, hash-chained ledger: founder subaccounts and the company-owned PullBid Founder Account ----------
CREATE SEQUENCE public.founder_ledger_seq;
CREATE TABLE public.founder_ledger (
  seq bigint PRIMARY KEY,
  id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
  account text NOT NULL CHECK (account IN ('founder','company')),
  founder_id uuid,
  source_founder_id uuid,
  order_id uuid,
  side text CHECK (side IN ('buyer','seller')),
  kind text NOT NULL CHECK (kind IN ('accrual','reversal','release','withdrawal_request','withdrawal_paid','withdrawal_failed','company_contribution','company_reversal','company_release','owner_transfer','correction')),
  from_bucket text CHECK (from_bucket IN ('pending','available','processing','paid','provisional','reconciled','transferred')),
  to_bucket text CHECK (to_bucket IN ('pending','available','processing','paid','provisional','reconciled','transferred')),
  amount_cents bigint NOT NULL CHECK (amount_cents > 0),
  reason text NOT NULL,
  month date,
  transfer_id uuid, withdrawal_id uuid, provider_ref text, actor_id uuid,
  idem_key text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  prev_hash text, row_hash text NOT NULL,
  CHECK ((account = 'founder') = (founder_id IS NOT NULL)),
  CHECK (from_bucket IS NOT NULL OR to_bucket IS NOT NULL)
);
CREATE INDEX founder_ledger_founder_idx ON public.founder_ledger (founder_id, seq);
CREATE INDEX founder_ledger_order_idx ON public.founder_ledger (order_id);
CREATE INDEX founder_ledger_source_idx ON public.founder_ledger (source_founder_id) WHERE account = 'company';

CREATE TABLE public.founder_withdrawals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), founder_id uuid NOT NULL REFERENCES public.founders(user_id),
  amount_cents bigint NOT NULL CHECK (amount_cents > 0),
  status text NOT NULL DEFAULT 'processing' CHECK (status IN ('processing','paid','failed')),
  final_payout boolean NOT NULL DEFAULT false, simulated boolean NOT NULL DEFAULT false,
  idem_key text NOT NULL UNIQUE, provider_ref text,
  requested_at timestamptz NOT NULL DEFAULT now(), settled_at timestamptz, settled_by uuid
);
CREATE TABLE public.founder_company_transfers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), amount_cents bigint NOT NULL CHECK (amount_cents > 0),
  status text NOT NULL CHECK (status IN ('simulated','confirmed')),
  reason text NOT NULL CHECK (length(btrim(reason)) >= 5),
  free_before_cents bigint NOT NULL, floor_cents bigint NOT NULL,
  sources jsonb NOT NULL DEFAULT '[]'::jsonb,
  idem_key text NOT NULL UNIQUE, provider_ref text, actor_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
-- Money a payment provider has confirmed is really set aside for this program. Empty until a funding plan is approved.
CREATE TABLE public.founder_company_funding (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), amount_cents bigint NOT NULL, provider_ref text NOT NULL UNIQUE,
  confirmed_at timestamptz NOT NULL, note text, actor_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);

-- ---------- agreements, notices, cases, reports, audit ----------
CREATE TABLE public.founder_agreement_versions (
  version integer PRIMARY KEY CHECK (version >= 1), title text NOT NULL, body text NOT NULL, body_sha256 text NOT NULL,
  published_at timestamptz NOT NULL DEFAULT now(), effective_at timestamptz NOT NULL, published_by uuid NOT NULL
);
CREATE TABLE public.founder_agreement_decisions (
  id bigserial PRIMARY KEY, founder_id uuid NOT NULL REFERENCES public.founders(user_id), version integer NOT NULL REFERENCES public.founder_agreement_versions(version),
  decision text NOT NULL CHECK (decision IN ('accepted','declined')), decided_at timestamptz NOT NULL DEFAULT now(),
  body_sha256 text NOT NULL, evidence jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX founder_agreement_decisions_idx ON public.founder_agreement_decisions (founder_id, version, decided_at);
CREATE TABLE public.founder_notices (
  id bigserial PRIMARY KEY, founder_id uuid NOT NULL, kind text NOT NULL, body text NOT NULL,
  effective_at timestamptz, month date, in_app_delivered boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX founder_notices_idx ON public.founder_notices (founder_id, id);
CREATE TABLE public.founder_notice_receipts (
  id bigserial PRIMARY KEY, notice_id bigint NOT NULL REFERENCES public.founder_notices(id), channel text NOT NULL CHECK (channel IN ('in_app','email')),
  event text NOT NULL CHECK (event IN ('sent','delivered','failed','read')), detail text, at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.founder_cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('fraud_investigation','founder_dispute','reinstatement_request')),
  founder_id uuid NOT NULL, referred_user_id uuid, order_id uuid,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','cleared','confirmed','granted','denied')),
  summary text NOT NULL CHECK (length(btrim(summary)) >= 5), resolution text,
  opened_by uuid, opened_at timestamptz NOT NULL DEFAULT now(), decided_by uuid, decided_at timestamptz
);
CREATE INDEX founder_cases_idx ON public.founder_cases (founder_id, status);
CREATE TABLE public.founder_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), report_no bigserial UNIQUE,
  kind text NOT NULL CHECK (kind IN ('full_account','filtered_search','founder','evidence_package')),
  format text NOT NULL CHECK (format IN ('pdf','xlsx','csv')),
  founder_id uuid, filters jsonb NOT NULL DEFAULT '{}'::jsonb, as_of timestamptz NOT NULL,
  row_count integer NOT NULL, content_sha256 text NOT NULL, dataset jsonb NOT NULL,
  actor_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), retain_until timestamptz, legal_hold boolean NOT NULL DEFAULT false
);
CREATE TABLE public.founder_audit (
  id bigserial PRIMARY KEY, actor_id uuid, action text NOT NULL, target text, details jsonb NOT NULL DEFAULT '{}'::jsonb, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX founder_audit_idx ON public.founder_audit (created_at DESC);

-- ---------- access: server only. Browsers reach none of these records directly. ----------
ALTER TABLE public.founder_program_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.founder_program_settings FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.founder_program_settings TO service_role;
ALTER TABLE public.founder_program_settings_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.founder_program_settings_history FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.founder_program_settings_history TO service_role;
ALTER TABLE public.founders ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.founders FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.founders TO service_role;
ALTER TABLE public.founder_status_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.founder_status_events FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.founder_status_events TO service_role;
ALTER TABLE public.founder_monthly_results ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.founder_monthly_results FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.founder_monthly_results TO service_role;
ALTER TABLE public.founder_referrals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.founder_referrals FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.founder_referrals TO service_role;
ALTER TABLE public.founder_sale_allocations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.founder_sale_allocations FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.founder_sale_allocations TO service_role;
ALTER TABLE public.founder_ledger ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.founder_ledger FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.founder_ledger TO service_role;
ALTER TABLE public.founder_withdrawals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.founder_withdrawals FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.founder_withdrawals TO service_role;
ALTER TABLE public.founder_company_transfers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.founder_company_transfers FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.founder_company_transfers TO service_role;
ALTER TABLE public.founder_company_funding ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.founder_company_funding FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.founder_company_funding TO service_role;
ALTER TABLE public.founder_agreement_versions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.founder_agreement_versions FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.founder_agreement_versions TO service_role;
ALTER TABLE public.founder_agreement_decisions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.founder_agreement_decisions FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.founder_agreement_decisions TO service_role;
ALTER TABLE public.founder_notices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.founder_notices FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.founder_notices TO service_role;
ALTER TABLE public.founder_notice_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.founder_notice_receipts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.founder_notice_receipts TO service_role;
ALTER TABLE public.founder_cases ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.founder_cases FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.founder_cases TO service_role;
ALTER TABLE public.founder_reports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.founder_reports FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.founder_reports TO service_role;
ALTER TABLE public.founder_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.founder_audit FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.founder_audit TO service_role;
REVOKE ALL ON SEQUENCE public.founder_ledger_seq FROM PUBLIC, anon, authenticated;

-- ---------- guards ----------
CREATE FUNCTION public.founder_append_only() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN RAISE EXCEPTION '% is append-only: corrections are new entries', TG_TABLE_NAME USING ERRCODE = '23514'; END $$;
CREATE TRIGGER founder_program_settings_history_append_only BEFORE UPDATE OR DELETE ON public.founder_program_settings_history FOR EACH ROW EXECUTE FUNCTION public.founder_append_only();
CREATE TRIGGER founder_program_settings_history_no_truncate BEFORE TRUNCATE ON public.founder_program_settings_history FOR EACH STATEMENT EXECUTE FUNCTION public.founder_append_only();
CREATE TRIGGER founder_status_events_append_only BEFORE UPDATE OR DELETE ON public.founder_status_events FOR EACH ROW EXECUTE FUNCTION public.founder_append_only();
CREATE TRIGGER founder_status_events_no_truncate BEFORE TRUNCATE ON public.founder_status_events FOR EACH STATEMENT EXECUTE FUNCTION public.founder_append_only();
CREATE TRIGGER founder_ledger_append_only BEFORE UPDATE OR DELETE ON public.founder_ledger FOR EACH ROW EXECUTE FUNCTION public.founder_append_only();
CREATE TRIGGER founder_ledger_no_truncate BEFORE TRUNCATE ON public.founder_ledger FOR EACH STATEMENT EXECUTE FUNCTION public.founder_append_only();
CREATE TRIGGER founder_company_transfers_append_only BEFORE UPDATE OR DELETE ON public.founder_company_transfers FOR EACH ROW EXECUTE FUNCTION public.founder_append_only();
CREATE TRIGGER founder_company_transfers_no_truncate BEFORE TRUNCATE ON public.founder_company_transfers FOR EACH STATEMENT EXECUTE FUNCTION public.founder_append_only();
CREATE TRIGGER founder_company_funding_append_only BEFORE UPDATE OR DELETE ON public.founder_company_funding FOR EACH ROW EXECUTE FUNCTION public.founder_append_only();
CREATE TRIGGER founder_company_funding_no_truncate BEFORE TRUNCATE ON public.founder_company_funding FOR EACH STATEMENT EXECUTE FUNCTION public.founder_append_only();
CREATE TRIGGER founder_agreement_versions_append_only BEFORE UPDATE OR DELETE ON public.founder_agreement_versions FOR EACH ROW EXECUTE FUNCTION public.founder_append_only();
CREATE TRIGGER founder_agreement_versions_no_truncate BEFORE TRUNCATE ON public.founder_agreement_versions FOR EACH STATEMENT EXECUTE FUNCTION public.founder_append_only();
CREATE TRIGGER founder_agreement_decisions_append_only BEFORE UPDATE OR DELETE ON public.founder_agreement_decisions FOR EACH ROW EXECUTE FUNCTION public.founder_append_only();
CREATE TRIGGER founder_agreement_decisions_no_truncate BEFORE TRUNCATE ON public.founder_agreement_decisions FOR EACH STATEMENT EXECUTE FUNCTION public.founder_append_only();
CREATE TRIGGER founder_notice_receipts_append_only BEFORE UPDATE OR DELETE ON public.founder_notice_receipts FOR EACH ROW EXECUTE FUNCTION public.founder_append_only();
CREATE TRIGGER founder_notice_receipts_no_truncate BEFORE TRUNCATE ON public.founder_notice_receipts FOR EACH STATEMENT EXECUTE FUNCTION public.founder_append_only();
CREATE TRIGGER founder_audit_append_only BEFORE UPDATE OR DELETE ON public.founder_audit FOR EACH ROW EXECUTE FUNCTION public.founder_append_only();
CREATE TRIGGER founder_audit_no_truncate BEFORE TRUNCATE ON public.founder_audit FOR EACH STATEMENT EXECUTE FUNCTION public.founder_append_only();
CREATE TRIGGER founder_monthly_results_append_only BEFORE UPDATE OR DELETE ON public.founder_monthly_results FOR EACH ROW EXECUTE FUNCTION public.founder_append_only();
CREATE TRIGGER founder_monthly_results_no_truncate BEFORE TRUNCATE ON public.founder_monthly_results FOR EACH STATEMENT EXECUTE FUNCTION public.founder_append_only();

CREATE FUNCTION public.founder_keep_records() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION '% records are never deleted', TG_TABLE_NAME USING ERRCODE = '23514'; END IF;
  IF TG_TABLE_NAME = 'founders' AND (NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.founder_no IS DISTINCT FROM OLD.founder_no OR NEW.tier IS DISTINCT FROM OLD.tier
     OR NEW.joined_at IS DISTINCT FROM OLD.joined_at OR NEW.referral_code IS DISTINCT FROM OLD.referral_code) THEN
    RAISE EXCEPTION 'a founder number, tier, join time and code never change' USING ERRCODE = '23514';
  END IF;
  IF TG_TABLE_NAME = 'founder_referrals' AND (NEW.referred_user_id IS DISTINCT FROM OLD.referred_user_id OR NEW.founder_id IS DISTINCT FROM OLD.founder_id
     OR NEW.attributed_at IS DISTINCT FROM OLD.attributed_at
     OR (OLD.buyer_expired_at IS NOT NULL AND NEW.buyer_expired_at IS DISTINCT FROM OLD.buyer_expired_at)
     OR (OLD.seller_expired_at IS NOT NULL AND NEW.seller_expired_at IS DISTINCT FROM OLD.seller_expired_at)) THEN
    RAISE EXCEPTION 'a referral is never reassigned and an expiry is permanent' USING ERRCODE = '23514';
  END IF;
  IF TG_TABLE_NAME = 'founder_sale_allocations' AND (NEW.order_id IS DISTINCT FROM OLD.order_id OR NEW.paid_at IS DISTINCT FROM OLD.paid_at OR NEW.month IS DISTINCT FROM OLD.month
     OR NEW.buyer_id IS DISTINCT FROM OLD.buyer_id OR NEW.seller_id IS DISTINCT FROM OLD.seller_id
     OR NEW.buyer_founder_id IS DISTINCT FROM OLD.buyer_founder_id OR NEW.seller_founder_id IS DISTINCT FROM OLD.seller_founder_id
     OR NEW.commission_at_payment_cents IS DISTINCT FROM OLD.commission_at_payment_cents) THEN
    RAISE EXCEPTION 'what was recorded at payment never changes' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER founders_keep BEFORE UPDATE OR DELETE ON public.founders FOR EACH ROW EXECUTE FUNCTION public.founder_keep_records();
CREATE TRIGGER founder_referrals_keep BEFORE UPDATE OR DELETE ON public.founder_referrals FOR EACH ROW EXECUTE FUNCTION public.founder_keep_records();
CREATE TRIGGER founder_sale_allocations_keep BEFORE UPDATE OR DELETE ON public.founder_sale_allocations FOR EACH ROW EXECUTE FUNCTION public.founder_keep_records();
CREATE TRIGGER founder_withdrawals_keep BEFORE DELETE ON public.founder_withdrawals FOR EACH ROW EXECUTE FUNCTION public.founder_keep_records();
CREATE TRIGGER founder_cases_keep BEFORE DELETE ON public.founder_cases FOR EACH ROW EXECUTE FUNCTION public.founder_keep_records();
CREATE TRIGGER founder_notices_keep BEFORE DELETE ON public.founder_notices FOR EACH ROW EXECUTE FUNCTION public.founder_keep_records();
CREATE TRIGGER founder_reports_keep BEFORE DELETE ON public.founder_reports FOR EACH ROW EXECUTE FUNCTION public.founder_keep_records();

CREATE FUNCTION public.founder_settings_history() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'program settings cannot be deleted' USING ERRCODE = '23514'; END IF;
  NEW.updated_at := now();
  INSERT INTO public.founder_program_settings_history (changed_by, reason, before, after) VALUES (NEW.updated_by, NEW.update_reason, to_jsonb(OLD), to_jsonb(NEW));
  RETURN NEW;
END $$;
CREATE TRIGGER founder_program_settings_history BEFORE UPDATE OR DELETE ON public.founder_program_settings FOR EACH ROW EXECUTE FUNCTION public.founder_settings_history();

-- Tamper evidence: each ledger line carries the hash of the one before it. One line at a time, numbered in commit order.
CREATE FUNCTION public.founder_ledger_hash_text(r public.founder_ledger) RETURNS text LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT format('%s|%s|%s|%s|%s|%s|%s|%s|%s|%s|%s|%s|%s|%s|%s|%s|%s|%s|%s|%s', coalesce(r.prev_hash,''), r.seq, r.id, r.account, coalesce(r.founder_id::text,''),
    coalesce(r.source_founder_id::text,''), coalesce(r.order_id::text,''), coalesce(r.side,''), r.kind, coalesce(r.from_bucket,''), coalesce(r.to_bucket,''),
    r.amount_cents, r.reason, coalesce(r.month::text,''), coalesce(r.transfer_id::text,''), coalesce(r.withdrawal_id::text,''), coalesce(r.provider_ref,''),
    coalesce(r.actor_id::text,''), r.idem_key, floor(extract(epoch FROM r.created_at) * 1000000)::bigint)
$$;
CREATE FUNCTION public.founder_ledger_chain() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('founder_ledger_chain', 0));
  IF EXISTS (SELECT 1 FROM public.founder_ledger WHERE idem_key = NEW.idem_key) THEN RETURN NULL; END IF;  -- a repeated event adds nothing
  NEW.seq := nextval('public.founder_ledger_seq');
  SELECT l.row_hash INTO NEW.prev_hash FROM public.founder_ledger l ORDER BY l.seq DESC LIMIT 1;
  NEW.row_hash := encode(sha256(convert_to(public.founder_ledger_hash_text(NEW), 'UTF8')), 'hex');
  RETURN NEW;
END $$;
CREATE TRIGGER founder_ledger_chain BEFORE INSERT ON public.founder_ledger FOR EACH ROW EXECUTE FUNCTION public.founder_ledger_chain();

CREATE FUNCTION public.founder_ledger_verify() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.founder_ledger; v_prev text := NULL; v_n bigint := 0;
BEGIN
  FOR r IN SELECT * FROM public.founder_ledger ORDER BY seq LOOP
    v_n := v_n + 1;
    IF r.prev_hash IS DISTINCT FROM v_prev OR r.row_hash <> encode(sha256(convert_to(public.founder_ledger_hash_text(r), 'UTF8')), 'hex') THEN
      RETURN jsonb_build_object('ok', false, 'lines', v_n, 'broken_at_seq', r.seq);
    END IF;
    v_prev := r.row_hash;
  END LOOP;
  RETURN jsonb_build_object('ok', true, 'lines', v_n, 'head', v_prev);
END $$;

-- ---------- small helpers ----------
CREATE FUNCTION public.founder_tier(_no integer) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN _no BETWEEN 1 AND 100 THEN 'diamond' WHEN _no BETWEEN 101 AND 500 THEN 'gold' WHEN _no BETWEEN 501 AND 1000 THEN 'silver' END $$;
CREATE FUNCTION public.founder_tier_bps(_tier text) RETURNS integer LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE _tier WHEN 'diamond' THEN 1000 WHEN 'gold' THEN 750 WHEN 'silver' THEN 500 ELSE 0 END $$;
CREATE FUNCTION public.founder_tier_spins(_tier text) RETURNS integer LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE _tier WHEN 'diamond' THEN 3 WHEN 'gold' THEN 2 WHEN 'silver' THEN 1 ELSE 0 END $$;
-- Program months are Eastern calendar months.
CREATE FUNCTION public.founder_month(_at timestamptz) RETURNS date LANGUAGE sql STABLE AS $$
  SELECT date_trunc('month', _at AT TIME ZONE 'America/New_York')::date $$;
CREATE FUNCTION public.founder_month_start(_month date) RETURNS timestamptz LANGUAGE sql STABLE AS $$
  SELECT (_month::timestamp AT TIME ZONE 'America/New_York') $$;

CREATE FUNCTION public.founder_log(_actor uuid, _action text, _target text, _details jsonb) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO public.founder_audit (actor_id, action, target, details) VALUES (_actor, _action, _target, coalesce(_details, '{}'::jsonb)) $$;

-- A notice is always recorded; the in-app alert uses the accepted 'system' kind and can never block the step that raised it.
CREATE FUNCTION public.founder_notify(_founder uuid, _kind text, _body text, _effective timestamptz, _month date) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id bigint; v_ok boolean := false;
BEGIN
  BEGIN
    PERFORM public.notify_user(_user_id => _founder, _type => 'system', _category => 'account', _body => left(_body, 480), _link => '/rewards');
    v_ok := true;
  EXCEPTION WHEN OTHERS THEN v_ok := false; END;
  INSERT INTO public.founder_notices (founder_id, kind, body, effective_at, month, in_app_delivered) VALUES (_founder, _kind, _body, _effective, _month, v_ok) RETURNING id INTO v_id;
  INSERT INTO public.founder_notice_receipts (notice_id, channel, event) VALUES (v_id, 'in_app', CASE WHEN v_ok THEN 'sent' ELSE 'failed' END);
  RETURN v_id;
END $$;

CREATE FUNCTION public.founder_related(_founder uuid, _other uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT _founder = _other
      OR EXISTS (SELECT 1 FROM public.founders f WHERE f.user_id = _founder AND _other = ANY(f.linked_user_ids))
      OR EXISTS (SELECT 1 FROM public.account_link_reviews a WHERE a.status = 'confirmed_duplicate'
                  AND ((a.user_a = _founder AND a.user_b = _other) OR (a.user_b = _founder AND a.user_a = _other))) $$;

CREATE FUNCTION public.founder_status_at(_founder uuid, _at timestamptz) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce((SELECT e.to_status FROM public.founder_status_events e WHERE e.founder_id = _founder AND e.effective_at <= _at ORDER BY e.effective_at DESC, e.id DESC LIMIT 1), 'active') $$;

-- Agreement in force at a moment, and whether this founder's latest answer to it by then was "accepted".
CREATE FUNCTION public.founder_agreement_in_force(_at timestamptz) RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT max(version) FROM public.founder_agreement_versions WHERE effective_at <= _at $$;
CREATE FUNCTION public.founder_agreement_ok(_founder uuid, _at timestamptz) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce((SELECT d.decision = 'accepted' FROM public.founder_agreement_decisions d
                    WHERE d.founder_id = _founder AND d.version = public.founder_agreement_in_force(_at) AND d.decided_at <= _at
                    ORDER BY d.decided_at DESC, d.id DESC LIMIT 1), false) $$;
-- May this founder earn on a sale paid at this moment? (Under investigation still accrues; release waits for the outcome.)
CREATE FUNCTION public.founder_can_earn(_founder uuid, _at timestamptz) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.founder_status_at(_founder, _at) IN ('active','grace','fraud_hold') AND public.founder_agreement_ok(_founder, _at) $$;

CREATE VIEW public.founder_bucket_balances WITH (security_invoker = true) AS
  SELECT account, founder_id, bucket, sum(delta)::bigint AS cents FROM (
    SELECT account, founder_id, to_bucket AS bucket, amount_cents AS delta FROM public.founder_ledger WHERE to_bucket IS NOT NULL
    UNION ALL
    SELECT account, founder_id, from_bucket, -amount_cents FROM public.founder_ledger WHERE from_bucket IS NOT NULL) x
  GROUP BY account, founder_id, bucket;
REVOKE ALL ON public.founder_bucket_balances FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.founder_bucket_balances TO service_role;

CREATE FUNCTION public.founder_balance(_account text, _founder uuid, _bucket text) RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce((SELECT cents FROM public.founder_bucket_balances b WHERE b.account = _account AND b.founder_id IS NOT DISTINCT FROM _founder AND b.bucket = _bucket), 0) $$;

CREATE FUNCTION public.founder_month_earned(_founder uuid, _month date) RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(sum(CASE WHEN a.buyer_founder_id = _founder THEN a.buyer_founder_cents ELSE 0 END + CASE WHEN a.seller_founder_id = _founder THEN a.seller_founder_cents ELSE 0 END), 0)::bigint
    FROM public.founder_sale_allocations a WHERE a.month = _month AND (a.buyer_founder_id = _founder OR a.seller_founder_id = _founder) $$;

CREATE FUNCTION public.founder_post(_account text, _founder uuid, _source uuid, _order uuid, _side text, _kind text, _from text, _to text, _amount bigint,
  _reason text, _month date, _idem text, _actor uuid DEFAULT NULL, _provider_ref text DEFAULT NULL, _transfer uuid DEFAULT NULL, _withdrawal uuid DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF _amount IS NULL OR _amount <= 0 THEN RETURN; END IF;
  INSERT INTO public.founder_ledger (seq, account, founder_id, source_founder_id, order_id, side, kind, from_bucket, to_bucket, amount_cents, reason, month, idem_key, actor_id, provider_ref, transfer_id, withdrawal_id, row_hash)
  VALUES (0, _account, _founder, _source, _order, _side, _kind, _from, _to, _amount, _reason, _month, _idem, _actor, _provider_ref, _transfer, _withdrawal, '');
END $$;

-- ---------- what a sale is worth to the program: the commission PullBid Live finally keeps on it ----------
CREATE FUNCTION public.founder_order_facts(_order_id uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE o public.orders%ROWTYPE; al public.seller_commission_allocations%ROWTYPE; v_channel text; v_ok boolean := true; v_why text;
  v_amount bigint; v_ref bigint; v_c bigint; v_adj bigint; v_week bigint; v_vip bigint; v_ended boolean; v_delivered timestamptz; v_dispute boolean; v_review boolean;
BEGIN
  SELECT * INTO o FROM public.orders WHERE id = _order_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('found', false); END IF;
  SELECT l.channel INTO v_channel FROM public.listings l WHERE l.id = o.listing_id;
  IF coalesce(o.is_giveaway, false) THEN v_ok := false; v_why := 'giveaway';
  ELSIF coalesce(v_channel, 'marketplace') <> 'marketplace' THEN v_ok := false; v_why := 'retail_division';
  END IF;
  v_amount := round(coalesce(o.amount, 0) * 100)::bigint;
  v_ref := least(v_amount, round(coalesce(o.refunded_amount, 0) * 100)::bigint);
  v_ended := coalesce(o.payment_status, '') IN ('cancelled','canceled','expired','failed','refunded') OR coalesce(o.status, '') IN ('cancelled','canceled','refunded');
  v_c := greatest(0, round(coalesce(o.commission_amount, 0) * 100)::bigint);
  -- commission handed back to the seller for this order
  SELECT coalesce(sum(CASE WHEN adjustment_type = 'manual_debit' THEN abs(amount_cents) ELSE -abs(amount_cents) END), 0) INTO v_adj
    FROM public.seller_commission_adjustments WHERE order_id = _order_id;
  -- this order's part (rounded against the program) of a weekly VIP credit
  SELECT * INTO al FROM public.seller_commission_allocations WHERE order_id = _order_id;
  IF FOUND AND al.commission_cents > 0 THEN
    SELECT coalesce(sum(commission_cents), 0) INTO v_week FROM public.seller_commission_allocations WHERE seller_id = al.seller_id AND week_start = al.week_start AND status <> 'released';
    SELECT coalesce(sum(abs(j.amount_cents)), 0) INTO v_vip FROM public.seller_commission_adjustments j JOIN public.seller_weekly_vip_reviews r ON r.id = j.review_id
     WHERE j.adjustment_type = 'vip_credit' AND j.order_id IS NULL AND r.seller_id = al.seller_id AND r.week_start = al.week_start;
    IF v_vip > 0 AND v_week > 0 THEN v_adj := v_adj - ceil(v_vip::numeric * al.commission_cents / v_week)::bigint; END IF;
  END IF;
  v_c := greatest(0, v_c + v_adj);
  IF v_ended THEN v_c := 0; ELSIF v_ref > 0 AND v_amount > 0 THEN v_c := v_c - ceil(v_c::numeric * v_ref / v_amount)::bigint; END IF;
  v_delivered := coalesce(o.carrier_delivered_at, o.delivered_at, o.buyer_received_at, (SELECT h.picked_up_at FROM public.order_pickup_handoffs h WHERE h.order_id = _order_id));
  v_dispute := EXISTS (SELECT 1 FROM public.disputes d WHERE d.order_id = _order_id AND d.closed_at IS NULL AND coalesce(d.status, 'open') NOT IN ('resolved','closed','dismissed','rejected'));
  v_review := EXISTS (SELECT 1 FROM public.seller_weekly_vip_reviews r WHERE al.order_id IS NOT NULL AND r.seller_id = al.seller_id AND r.week_start = al.week_start AND r.status = 'pending_review');
  RETURN jsonb_build_object('found', true, 'paid', o.payment_status = 'paid' OR (o.paid_at IS NOT NULL AND NOT v_ended) OR v_ref > 0,
    'channel_eligible', v_ok, 'ineligible_reason', v_why, 'ended', v_ended,
    'commission_cents', CASE WHEN v_ok THEN v_c ELSE 0 END, 'merch_cents', CASE WHEN v_ended THEN 0 ELSE v_amount - v_ref END,
    'delivered_at', v_delivered, 'dispute_open', v_dispute,
    'settled', v_delivered IS NOT NULL AND NOT v_dispute AND NOT v_review AND (al.order_id IS NULL OR al.status IN ('confirmed','released')));
END $$;

-- ---------- status changes ----------
CREATE FUNCTION public.founder_set_status(_founder uuid, _to text, _effective timestamptz, _reason text, _actor uuid, _month date) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE f public.founders%ROWTYPE; v_earning boolean;
BEGIN
  SELECT * INTO f FROM public.founders WHERE user_id = _founder FOR UPDATE;
  IF NOT FOUND OR f.financial_status = _to THEN RETURN; END IF;
  v_earning := _to IN ('active','grace','fraud_hold');
  UPDATE public.founders SET financial_status = _to, status_since = _effective,
    ineligible_since = CASE WHEN v_earning THEN NULL WHEN f.ineligible_since IS NOT NULL THEN f.ineligible_since ELSE _effective END,
    ineligible_reason = CASE WHEN v_earning THEN NULL WHEN f.ineligible_since IS NOT NULL THEN f.ineligible_reason ELSE _reason END,
    failed_months = CASE WHEN _to = 'active' THEN 0 ELSE failed_months END,
    termination_notice_at = CASE WHEN _to IN ('active','grace') THEN NULL ELSE termination_notice_at END,
    termination_effective_at = CASE WHEN _to IN ('active','grace') THEN NULL ELSE termination_effective_at END
   WHERE user_id = _founder;
  INSERT INTO public.founder_status_events (founder_id, from_status, to_status, effective_at, reason, month, actor_id) VALUES (_founder, f.financial_status, _to, _effective, _reason, _month, _actor);
END $$;

-- ---------- joining: numbers are handed out one at a time ----------
CREATE FUNCTION public.founder_join(_user_id uuid, _identity_keys text[], _linked uuid[], _agreement_version integer, _evidence jsonb DEFAULT '{}'::jsonb, _at timestamptz DEFAULT now())
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.founder_program_settings%ROWTYPE; p record; u record; v_no integer; v_code text; v_ver integer; v_sha text;
  v_keys text[] := coalesce(_identity_keys, '{}'); v_linked uuid[] := coalesce(_linked, '{}');
BEGIN
  SELECT * INTO s FROM public.founder_program_settings;
  IF NOT s.enrollment_open THEN RETURN jsonb_build_object('ok', false, 'reason', 'closed'); END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('founder_join', 0));
  IF EXISTS (SELECT 1 FROM public.founders WHERE user_id = _user_id) THEN RETURN jsonb_build_object('ok', false, 'reason', 'already_founder'); END IF;
  SELECT username, phone_verified INTO p FROM public.profiles WHERE id = _user_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'no_account'); END IF;
  SELECT email_confirmed_at, banned_until, deleted_at INTO u FROM auth.users WHERE id = _user_id;
  IF NOT FOUND OR u.deleted_at IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'no_account'); END IF;
  IF u.email_confirmed_at IS NULL OR NOT coalesce(p.phone_verified, false)
     OR NOT EXISTS (SELECT 1 FROM unnest(v_keys) k WHERE k LIKE 'phone:%') OR NOT EXISTS (SELECT 1 FROM unnest(v_keys) k WHERE k LIKE 'email:%') THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_verified');
  END IF;
  IF (u.banned_until IS NOT NULL AND u.banned_until > _at)
     OR EXISTS (SELECT 1 FROM public.user_suspensions x WHERE x.user_id = _user_id AND x.active AND (x.expires_at IS NULL OR x.expires_at > _at)) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_in_good_standing');
  END IF;
  IF EXISTS (SELECT 1 FROM public.founders f WHERE f.identity_keys && v_keys OR _user_id = ANY(f.linked_user_ids) OR f.user_id = ANY(v_linked) OR f.linked_user_ids && v_linked
               OR public.founder_related(f.user_id, _user_id)) THEN
    PERFORM public.founder_log(_user_id, 'join_refused_duplicate_person', _user_id::text, '{}'::jsonb);
    RETURN jsonb_build_object('ok', false, 'reason', 'duplicate_person');
  END IF;
  v_ver := public.founder_agreement_in_force(_at);
  IF v_ver IS NOT NULL AND _agreement_version IS DISTINCT FROM v_ver THEN RETURN jsonb_build_object('ok', false, 'reason', 'agreement_required', 'version', v_ver); END IF;
  SELECT coalesce(max(founder_no), 0) + 1 INTO v_no FROM public.founders;
  IF v_no > 1000 THEN RETURN jsonb_build_object('ok', false, 'reason', 'full'); END IF;
  LOOP
    v_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.founders WHERE referral_code = v_code);
  END LOOP;
  INSERT INTO public.founders (user_id, founder_no, tier, joined_at, referral_code, identity_keys, linked_user_ids, username_at_join, status_since, spins_granted)
  VALUES (_user_id, v_no, public.founder_tier(v_no), _at, v_code, v_keys, v_linked, p.username, _at, public.founder_tier_spins(public.founder_tier(v_no)));
  INSERT INTO public.founder_status_events (founder_id, from_status, to_status, effective_at, reason) VALUES (_user_id, NULL, 'active', _at, 'joined');
  IF v_ver IS NOT NULL THEN
    SELECT body_sha256 INTO v_sha FROM public.founder_agreement_versions WHERE version = v_ver;
    INSERT INTO public.founder_agreement_decisions (founder_id, version, decision, decided_at, body_sha256, evidence) VALUES (_user_id, v_ver, 'accepted', _at, v_sha, coalesce(_evidence, '{}'::jsonb));
  END IF;
  PERFORM public.founder_log(_user_id, 'joined', _user_id::text, jsonb_build_object('founder_no', v_no, 'tier', public.founder_tier(v_no)));
  RETURN jsonb_build_object('ok', true, 'founder_no', v_no, 'tier', public.founder_tier(v_no), 'referral_code', v_code);
END $$;

-- ---------- monthly qualification ----------
CREATE FUNCTION public.founder_month_metrics(_founder uuid, _month date, _upto timestamptz) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.founder_program_settings%ROWTYPE; f public.founders%ROWTYPE; v_from timestamptz := public.founder_month_start(_month);
  v_to timestamptz := least(public.founder_month_start((_month + interval '1 month')::date), _upto); v_n integer; v_p integer; v_s integer; v_sales bigint; v_recent boolean; v_q boolean;
BEGIN
  SELECT * INTO s FROM public.founder_program_settings; SELECT * INTO f FROM public.founders WHERE user_id = _founder;
  SELECT count(*) FILTER (WHERE r.attributed_at >= v_from AND r.attributed_at < v_to),
         count(*) FILTER (WHERE r.first_purchase_at >= v_from AND r.first_purchase_at < v_to),
         count(*) FILTER (WHERE r.first_sale_completed_at >= v_from AND r.first_sale_completed_at < v_to)
    INTO v_n, v_p, v_s FROM public.founder_referrals r WHERE r.founder_id = _founder AND r.status = 'active';
  SELECT coalesce(sum(a.merch_cents), 0) INTO v_sales FROM public.founder_sale_allocations a
   WHERE a.month = _month AND a.paid_at < v_to AND a.channel_eligible AND a.final_commission_cents > 0
     AND ((a.buyer_founder_id = _founder AND a.buyer_state NOT IN ('none','excluded_void','excluded_related')) OR (a.seller_founder_id = _founder AND a.seller_state NOT IN ('none','excluded_void','excluded_related')));
  v_recent := greatest(coalesce(f.last_conversion_at, f.joined_at), f.joined_at) >= v_to - make_interval(days => s.conversion_days);
  v_q := v_recent AND ((v_n >= s.qualify_referrals AND v_p >= s.qualify_purchasers) OR v_s >= s.qualify_sellers OR v_sales >= s.qualify_sales_cents);
  RETURN jsonb_build_object('new_referrals', v_n, 'purchasers', v_p, 'sellers', v_s, 'sales_cents', v_sales, 'converted_recently', v_recent, 'qualified', v_q);
END $$;

-- While paused, qualifying activity brings a founder back from that moment on. Nothing paused is paid afterwards.
CREATE FUNCTION public.founder_try_reactivate(_founder uuid, _at timestamptz) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE f public.founders%ROWTYPE; m jsonb;
BEGIN
  SELECT * INTO f FROM public.founders WHERE user_id = _founder FOR UPDATE;
  IF NOT FOUND OR f.financial_status NOT IN ('suspended','final_warning') THEN RETURN false; END IF;
  m := public.founder_month_metrics(_founder, public.founder_month(_at), _at + interval '1 microsecond');
  IF NOT (m->>'qualified')::boolean THEN RETURN false; END IF;
  PERFORM public.founder_set_status(_founder, 'active', _at, 'requalified', NULL, public.founder_month(_at));
  PERFORM public.founder_notify(_founder, 'reactivated', 'Your Founder earnings are active again from now. Sales made while paused are not paid.', _at, public.founder_month(_at));
  RETURN true;
END $$;

-- Closes one Eastern calendar month. Each founder is decided once per month; a closed month is never reopened.
CREATE FUNCTION public.founder_evaluate_month(_month date, _now timestamptz DEFAULT now()) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.founder_program_settings%ROWTYPE; f public.founders%ROWTYPE; m jsonb; v_eff timestamptz := public.founder_month_start((_month + interval '1 month')::date);
  v_next timestamptz := public.founder_month_start((_month + interval '2 month')::date); v_to text; v_fail integer; v_term timestamptz; v_done integer := 0;
BEGIN
  IF _month <> date_trunc('month', _month)::date THEN RAISE EXCEPTION 'month must be the first day of a month'; END IF;
  IF _now < v_eff THEN RAISE EXCEPTION 'month % is not over yet', _month; END IF;
  SELECT * INTO s FROM public.founder_program_settings;
  FOR f IN SELECT * FROM public.founders x WHERE x.financial_status NOT IN ('terminated','fraud_hold')
            AND x.joined_at < public.founder_month_start(_month)            -- the month someone joins is never judged
            AND NOT EXISTS (SELECT 1 FROM public.founder_monthly_results r WHERE r.founder_id = x.user_id AND r.month = _month)
            ORDER BY x.founder_no FOR UPDATE LOOP
    m := public.founder_month_metrics(f.user_id, _month, v_eff);
    v_to := f.financial_status; v_term := NULL;
    IF (m->>'qualified')::boolean THEN
      v_to := 'active';
      UPDATE public.founders SET failed_months = 0 WHERE user_id = f.user_id;
      IF f.financial_status <> 'active' THEN
        PERFORM public.founder_set_status(f.user_id, 'active', v_eff, 'qualified for ' || to_char(_month, 'YYYY-MM'), NULL, _month);
        PERFORM public.founder_notify(f.user_id, 'qualified', 'You met the monthly Founder requirement. Your earnings are active.', v_eff, _month);
      END IF;
    ELSE
      v_fail := f.failed_months + 1;
      UPDATE public.founders SET failed_months = v_fail WHERE user_id = f.user_id;
      IF v_fail = 1 THEN
        v_to := 'grace';
        PERFORM public.founder_set_status(f.user_id, 'grace', v_eff, 'missed ' || to_char(_month, 'YYYY-MM') || ': grace month', NULL, _month);
        PERFORM public.founder_notify(f.user_id, 'grace', 'You did not meet the monthly Founder requirement. This month is a grace month: you keep earning. Missing it again pauses new earnings.', v_eff, _month);
      ELSIF v_fail = 2 THEN
        v_to := 'suspended';
        PERFORM public.founder_set_status(f.user_id, 'suspended', v_eff, 'missed two months in a row', NULL, _month);
        PERFORM public.founder_notify(f.user_id, 'suspended', 'New Founder earnings are paused from now after two missed months. Everything already earned stays yours. Qualifying activity restarts earnings from that moment.', v_eff, _month);
      ELSIF v_fail = 3 THEN
        v_to := 'final_warning'; v_term := greatest(v_next, v_eff + make_interval(days => s.termination_notice_days));
        PERFORM public.founder_set_status(f.user_id, 'final_warning', v_eff, 'missed three months in a row: final warning', NULL, _month);
        UPDATE public.founders SET termination_notice_at = v_eff, termination_effective_at = v_term WHERE user_id = f.user_id;
        PERFORM public.founder_notify(f.user_id, 'termination_notice', 'Final warning: unless you qualify first, your Founder financial participation ends on ' || to_char(v_term AT TIME ZONE 'America/New_York', 'Mon DD, YYYY') || ' (Eastern). Your Founder recognition and everything already earned are kept.', v_term, _month);
      ELSE
        SELECT termination_effective_at INTO v_term FROM public.founders WHERE user_id = f.user_id;
        IF v_term IS NULL THEN  -- no notice on record: give the full notice now instead of ending anything
          v_term := v_eff + make_interval(days => s.termination_notice_days); v_to := 'final_warning';
          UPDATE public.founders SET termination_notice_at = v_eff, termination_effective_at = v_term WHERE user_id = f.user_id;
          PERFORM public.founder_notify(f.user_id, 'termination_notice', 'Final warning: your Founder financial participation ends on ' || to_char(v_term AT TIME ZONE 'America/New_York', 'Mon DD, YYYY') || ' (Eastern) unless you qualify first.', v_term, _month);
        ELSIF v_term <= _now THEN
          v_to := 'terminated';
          PERFORM public.founder_set_status(f.user_id, 'terminated', greatest(v_term, v_eff), 'missed four months in a row', NULL, _month);
          PERFORM public.founder_notify(f.user_id, 'terminated', 'Your Founder financial participation has ended. Your recognition, your history and everything already earned are kept, and legitimate amounts are still paid.', greatest(v_term, v_eff), _month);
        ELSE v_to := 'final_warning';
        END IF;
      END IF;
    END IF;
    INSERT INTO public.founder_monthly_results (founder_id, month, new_referrals, purchasers, sellers, sales_cents, converted_recently, qualified, status_before, status_after, evaluated_at, effective_at)
    VALUES (f.user_id, _month, (m->>'new_referrals')::int, (m->>'purchasers')::int, (m->>'sellers')::int, (m->>'sales_cents')::bigint, (m->>'converted_recently')::boolean, (m->>'qualified')::boolean, f.financial_status, v_to, _now, v_eff);
    v_done := v_done + 1;
  END LOOP;
  RETURN v_done;
END $$;

-- A final warning whose date has arrived (four missed months, full notice given) ends financial participation.
CREATE FUNCTION public.founder_apply_terminations(_at timestamptz DEFAULT now()) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE f public.founders%ROWTYPE; v_n integer := 0;
BEGIN
  FOR f IN SELECT * FROM public.founders WHERE financial_status = 'final_warning' AND failed_months >= 4 AND termination_effective_at IS NOT NULL AND termination_effective_at <= _at
             AND termination_notice_at <= termination_effective_at - interval '30 days' FOR UPDATE LOOP
    PERFORM public.founder_set_status(f.user_id, 'terminated', f.termination_effective_at, 'missed four months in a row', NULL, public.founder_month(f.termination_effective_at));
    PERFORM public.founder_notify(f.user_id, 'terminated', 'Your Founder financial participation has ended. Your recognition, your history and everything already earned are kept.', f.termination_effective_at, NULL);
    v_n := v_n + 1;
  END LOOP;
  RETURN v_n;
END $$;

-- ---------- referral attribution: first valid one, verified person, genuinely new, never self or related ----------
CREATE FUNCTION public.founder_attribute(_referred uuid, _code text, _identity_keys text[], _linked uuid[], _at timestamptz DEFAULT now())
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.founder_program_settings%ROWTYPE; f public.founders%ROWTYPE; p record; u record; v_keys text[] := coalesce(_identity_keys, '{}'); v_linked uuid[] := coalesce(_linked, '{}');
BEGIN
  SELECT * INTO s FROM public.founder_program_settings;
  IF NOT s.referrals_enabled THEN RETURN jsonb_build_object('ok', false, 'reason', 'closed'); END IF;
  SELECT * INTO f FROM public.founders WHERE referral_code = upper(btrim(coalesce(_code, '')));
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'invalid_code'); END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('founder_attribute:' || _referred::text, 0));
  IF EXISTS (SELECT 1 FROM public.founder_referrals WHERE referred_user_id = _referred) THEN RETURN jsonb_build_object('ok', false, 'reason', 'already_attributed'); END IF;
  IF f.financial_status IN ('terminated','fraud_hold') OR f.recognition_revoked_at IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'founder_unavailable'); END IF;
  SELECT username, phone_verified, created_at INTO p FROM public.profiles WHERE id = _referred;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'no_account'); END IF;
  SELECT email_confirmed_at, deleted_at INTO u FROM auth.users WHERE id = _referred;
  IF NOT FOUND OR u.deleted_at IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'no_account'); END IF;
  IF u.email_confirmed_at IS NULL OR NOT coalesce(p.phone_verified, false)
     OR NOT EXISTS (SELECT 1 FROM unnest(v_keys) k WHERE k LIKE 'phone:%') OR NOT EXISTS (SELECT 1 FROM unnest(v_keys) k WHERE k LIKE 'email:%') THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_verified');
  END IF;
  IF public.founder_related(f.user_id, _referred) OR f.user_id = ANY(v_linked) OR f.linked_user_ids && v_linked OR f.identity_keys && v_keys THEN
    PERFORM public.founder_log(_referred, 'attribution_refused_related', f.user_id::text, '{}'::jsonb);
    RETURN jsonb_build_object('ok', false, 'reason', 'related');
  END IF;
  IF EXISTS (SELECT 1 FROM public.founder_referrals r WHERE r.identity_keys && v_keys OR r.referred_user_id = ANY(v_linked)) THEN
    PERFORM public.founder_log(_referred, 'attribution_refused_duplicate_person', f.user_id::text, '{}'::jsonb);
    RETURN jsonb_build_object('ok', false, 'reason', 'duplicate_person');
  END IF;
  IF s.opened_at IS NULL OR p.created_at < s.opened_at OR p.created_at < _at - make_interval(days => s.attribution_window_days)
     OR EXISTS (SELECT 1 FROM public.orders o WHERE (o.buyer_id = _referred OR o.seller_id = _referred) AND o.payment_status = 'paid') THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_new');
  END IF;
  INSERT INTO public.founder_referrals (referred_user_id, founder_id, attributed_at, identity_keys, username_at_attribution) VALUES (_referred, f.user_id, _at, v_keys, p.username);
  PERFORM public.founder_log(_referred, 'attributed', f.user_id::text, jsonb_build_object('founder_no', f.founder_no));
  PERFORM public.founder_try_reactivate(f.user_id, _at);
  RETURN jsonb_build_object('ok', true, 'founder_no', f.founder_no);
END $$;

-- ---------- a paid sale: who is attributed, and whether each side can earn, fixed at the payment moment ----------
CREATE FUNCTION public.founder_side(_ref public.founder_referrals, _side text, _buyer uuid, _seller uuid, _paid timestamptz, _days integer) RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_last timestamptz; v_exp timestamptz;
BEGIN
  IF _ref.referred_user_id IS NULL THEN RETURN 'none'; END IF;
  IF _ref.status <> 'active' THEN RETURN 'excluded_void'; END IF;
  IF public.founder_related(_ref.founder_id, _buyer) OR public.founder_related(_ref.founder_id, _seller) THEN RETURN 'excluded_related'; END IF;
  IF _side = 'buyer' THEN v_last := coalesce(_ref.last_purchase_at, _ref.attributed_at); v_exp := _ref.buyer_expired_at;
  ELSE v_last := coalesce(_ref.last_sale_at, _ref.attributed_at); v_exp := _ref.seller_expired_at; END IF;
  IF v_exp IS NOT NULL OR _paid >= v_last + make_interval(days => _days) THEN RETURN 'expired_referral'; END IF;
  IF NOT public.founder_can_earn(_ref.founder_id, _paid) THEN RETURN 'founder_ineligible'; END IF;
  RETURN 'eligible';
END $$;

CREATE FUNCTION public.founder_reconcile_sale(_order_id uuid, _at timestamptz DEFAULT now()) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a public.founder_sale_allocations%ROWTYPE; s public.founder_program_settings%ROWTYPE; fx jsonb; v_c bigint; v_side text; v_founder uuid; v_state text; v_bps integer; v_div integer;
  v_share bigint; v_pf bigint; v_pc bigint; v_nf bigint; v_nc bigint; v_extra bigint; v_room bigint; v_rev integer; v_changed boolean := false; v_why text;
  v_bf bigint; v_bc bigint; v_sf bigint; v_sc bigint; v_left bigint; v_del timestamptz; v_rec timestamptz; v_fb text; v_cb text;
BEGIN
  SELECT * INTO a FROM public.founder_sale_allocations WHERE order_id = _order_id FOR UPDATE;
  IF NOT FOUND THEN RETURN 'no_allocation'; END IF;
  SELECT * INTO s FROM public.founder_program_settings;
  fx := public.founder_order_facts(_order_id);
  v_c := CASE WHEN a.channel_eligible AND coalesce((fx->>'found')::boolean, false) THEN (fx->>'commission_cents')::bigint ELSE 0 END;
  IF NOT coalesce((fx->>'found')::boolean, false) THEN v_c := a.final_commission_cents; END IF;   -- a missing order changes nothing by itself
  v_rev := a.revision + 1; v_left := v_c / 10;                                                     -- 10% ceiling across everyone
  v_bf := a.buyer_founder_cents; v_bc := a.buyer_company_cents; v_sf := a.seller_founder_cents; v_sc := a.seller_company_cents;
  v_fb := CASE WHEN a.released_at IS NULL THEN 'pending' ELSE 'available' END; v_cb := CASE WHEN a.released_at IS NULL THEN 'provisional' ELSE 'reconciled' END;
  FOREACH v_side IN ARRAY ARRAY['seller','buyer'] LOOP
    IF v_side = 'seller' THEN v_founder := a.seller_founder_id; v_state := a.seller_state; v_bps := a.seller_bps; v_div := a.seller_divisor; v_pf := a.seller_founder_cents; v_pc := a.seller_company_cents;
    ELSE v_founder := a.buyer_founder_id; v_state := a.buyer_state; v_bps := a.buyer_bps; v_div := a.buyer_divisor; v_pf := a.buyer_founder_cents; v_pc := a.buyer_company_cents; END IF;
    v_share := CASE WHEN v_state IN ('eligible','expired_referral','founder_ineligible') THEN least(v_left, (v_c * v_bps) / (10000 * v_div)) ELSE 0 END;
    v_left := v_left - v_share;
    IF v_state = 'eligible' THEN
      IF v_share <= v_pf + v_pc THEN v_nf := least(v_share, v_pf); v_nc := v_share - v_nf;
      ELSE
        PERFORM pg_advisory_xact_lock(hashtextextended('founder_cap:' || v_founder::text, 0));
        v_extra := v_share - v_pf - v_pc;
        v_room := greatest(0, s.monthly_cap_cents - public.founder_month_earned(v_founder, a.month));
        v_nf := v_pf + least(v_extra, v_room); v_nc := v_share - v_nf;
      END IF;
      v_why := 'over_cap';
    ELSE v_nf := 0; v_nc := v_share; v_why := CASE v_state WHEN 'expired_referral' THEN 'referral_expired' ELSE 'founder_ineligible' END;
    END IF;
    IF v_nf > v_pf THEN PERFORM public.founder_post('founder', v_founder, NULL, _order_id, v_side, 'accrual', NULL, v_fb, v_nf - v_pf, 'share of final commission', a.month, format('%s:%s:f:r%s', _order_id, v_side, v_rev));
    ELSIF v_nf < v_pf THEN PERFORM public.founder_post('founder', v_founder, NULL, _order_id, v_side, 'reversal', v_fb, NULL, v_pf - v_nf, 'final commission reduced', a.month, format('%s:%s:f:r%s', _order_id, v_side, v_rev)); END IF;
    IF v_nc > v_pc THEN PERFORM public.founder_post('company', NULL, v_founder, _order_id, v_side, 'company_contribution', NULL, v_cb, v_nc - v_pc, v_why, a.month, format('%s:%s:c:r%s', _order_id, v_side, v_rev));
    ELSIF v_nc < v_pc THEN PERFORM public.founder_post('company', NULL, v_founder, _order_id, v_side, 'company_reversal', v_cb, NULL, v_pc - v_nc, 'final commission reduced', a.month, format('%s:%s:c:r%s', _order_id, v_side, v_rev)); END IF;
    IF v_nf <> v_pf OR v_nc <> v_pc THEN v_changed := true; END IF;
    IF v_side = 'seller' THEN v_sf := v_nf; v_sc := v_nc; ELSE v_bf := v_nf; v_bc := v_nc; END IF;
  END LOOP;
  v_del := coalesce(a.delivered_at, (fx->>'delivered_at')::timestamptz);
  v_rec := a.reconciled_at;
  IF v_rec IS NULL AND coalesce((fx->>'settled')::boolean, false) THEN v_rec := greatest(_at, v_del); END IF;
  UPDATE public.founder_sale_allocations SET final_commission_cents = v_c, merch_cents = coalesce((fx->>'merch_cents')::bigint, merch_cents),
    buyer_founder_cents = v_bf, buyer_company_cents = v_bc, seller_founder_cents = v_sf, seller_company_cents = v_sc,
    delivered_at = v_del, reconciled_at = v_rec,
    release_at = coalesce(release_at, CASE WHEN v_rec IS NOT NULL THEN greatest(v_del, v_rec) + make_interval(days => s.hold_days) END),
    state = CASE WHEN coalesce((fx->>'ended')::boolean, false) OR (v_c = 0 AND a.commission_at_payment_cents > 0) THEN 'reversed' WHEN v_rec IS NOT NULL THEN 'reconciled' ELSE 'provisional' END,
    revision = CASE WHEN v_changed THEN v_rev ELSE revision END, updated_at = _at
   WHERE order_id = _order_id;
  IF v_del IS NOT NULL AND a.channel_eligible AND v_c > 0 THEN
    UPDATE public.founder_referrals SET first_sale_completed_at = v_del WHERE referred_user_id = a.seller_id AND first_sale_completed_at IS NULL AND status = 'active';
  END IF;
  RETURN CASE WHEN v_changed THEN 'changed' ELSE 'unchanged' END;
END $$;

CREATE FUNCTION public.founder_record_sale(_order_id uuid, _at timestamptz DEFAULT now()) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE o public.orders%ROWTYPE; s public.founder_program_settings%ROWTYPE; rb public.founder_referrals%ROWTYPE; rs public.founder_referrals%ROWTYPE; fx jsonb;
  v_bs text; v_ss text; v_bf uuid; v_sf uuid; v_bb integer := 0; v_sb integer := 0; v_bd integer := 1; v_sd integer := 1; v_valid text[] := ARRAY['eligible','expired_referral','founder_ineligible'];
  v_ok boolean; v_c bigint; v_paid timestamptz; v_n integer;
BEGIN
  SELECT * INTO s FROM public.founder_program_settings;
  IF NOT s.earnings_enabled THEN RETURN 'off'; END IF;
  SELECT * INTO o FROM public.orders WHERE id = _order_id;
  IF NOT FOUND THEN RETURN 'no_order'; END IF;
  IF EXISTS (SELECT 1 FROM public.founder_sale_allocations WHERE order_id = _order_id) THEN RETURN public.founder_reconcile_sale(_order_id, _at); END IF;
  IF o.payment_status IS DISTINCT FROM 'paid' OR o.paid_at IS NULL THEN RETURN 'not_paid'; END IF;
  v_paid := o.paid_at;
  PERFORM pg_advisory_xact_lock(hashtextextended('founder_sale:' || _order_id::text, 0));
  IF EXISTS (SELECT 1 FROM public.founder_sale_allocations WHERE order_id = _order_id) THEN RETURN public.founder_reconcile_sale(_order_id, _at); END IF;
  SELECT * INTO rb FROM public.founder_referrals WHERE referred_user_id = o.buyer_id FOR UPDATE;
  SELECT * INTO rs FROM public.founder_referrals WHERE referred_user_id = o.seller_id FOR UPDATE;
  IF rb.referred_user_id IS NULL AND rs.referred_user_id IS NULL THEN RETURN 'no_referral'; END IF;
  fx := public.founder_order_facts(_order_id);
  v_ok := (fx->>'channel_eligible')::boolean; v_c := (fx->>'commission_cents')::bigint;
  v_bs := public.founder_side(rb, 'buyer', o.buyer_id, o.seller_id, v_paid, s.referral_expiry_days);
  v_ss := public.founder_side(rs, 'seller', o.buyer_id, o.seller_id, v_paid, s.referral_expiry_days);
  v_bf := rb.founder_id; v_sf := rs.founder_id;
  IF v_bs = ANY(v_valid) THEN v_bb := public.founder_tier_bps((SELECT tier FROM public.founders WHERE user_id = v_bf)); END IF;
  IF v_ss = ANY(v_valid) THEN v_sb := public.founder_tier_bps((SELECT tier FROM public.founders WHERE user_id = v_sf)); END IF;
  IF v_bs = ANY(v_valid) AND v_ss = ANY(v_valid) THEN
    IF v_bf = v_sf THEN        -- the same founder on both sides earns one full share, carried on the seller side
      v_ss := CASE WHEN 'eligible' IN (v_bs, v_ss) THEN 'eligible' WHEN 'founder_ineligible' IN (v_bs, v_ss) THEN 'founder_ineligible' ELSE 'expired_referral' END;
      v_bs := 'same_founder'; v_bb := 0;
    ELSE v_bd := 2; v_sd := 2;  -- two different founders: half of each one's own tier share
    END IF;
  END IF;
  INSERT INTO public.founder_sale_allocations (order_id, paid_at, month, buyer_id, seller_id, stream_id, order_number, channel_eligible, ineligible_reason, merch_cents, commission_at_payment_cents,
    buyer_founder_id, buyer_state, buyer_bps, buyer_divisor, buyer_agreement_version, seller_founder_id, seller_state, seller_bps, seller_divisor, seller_agreement_version)
  VALUES (_order_id, v_paid, public.founder_month(v_paid), o.buyer_id, o.seller_id, o.stream_id, o.order_number, v_ok, fx->>'ineligible_reason', (fx->>'merch_cents')::bigint, v_c,
    v_bf, v_bs, v_bb, v_bd, CASE WHEN v_bf IS NOT NULL THEN public.founder_agreement_in_force(v_paid) END, v_sf, v_ss, v_sb, v_sd, CASE WHEN v_sf IS NOT NULL THEN public.founder_agreement_in_force(v_paid) END)
  ON CONFLICT (order_id) DO NOTHING;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n = 0 THEN RETURN public.founder_reconcile_sale(_order_id, _at); END IF;
  -- activity clocks: purchases and sales are tracked separately; an expiry is recorded at its exact cutoff and is permanent
  IF rb.referred_user_id IS NOT NULL AND rb.status = 'active' THEN
    IF rb.buyer_expired_at IS NULL AND v_paid >= coalesce(rb.last_purchase_at, rb.attributed_at) + make_interval(days => s.referral_expiry_days) THEN
      UPDATE public.founder_referrals SET buyer_expired_at = coalesce(last_purchase_at, attributed_at) + make_interval(days => s.referral_expiry_days) WHERE referred_user_id = rb.referred_user_id;
    ELSIF rb.buyer_expired_at IS NULL AND v_ok THEN
      UPDATE public.founder_referrals SET first_purchase_at = coalesce(first_purchase_at, v_paid), last_purchase_at = greatest(coalesce(last_purchase_at, v_paid), v_paid), buyer_warn_stage = 0 WHERE referred_user_id = rb.referred_user_id;
      IF rb.first_purchase_at IS NULL THEN UPDATE public.founders SET last_conversion_at = greatest(coalesce(last_conversion_at, v_paid), v_paid) WHERE user_id = rb.founder_id; END IF;
    END IF;
  END IF;
  IF rs.referred_user_id IS NOT NULL AND rs.status = 'active' THEN
    IF rs.seller_expired_at IS NULL AND v_paid >= coalesce(rs.last_sale_at, rs.attributed_at) + make_interval(days => s.referral_expiry_days) THEN
      UPDATE public.founder_referrals SET seller_expired_at = coalesce(last_sale_at, attributed_at) + make_interval(days => s.referral_expiry_days) WHERE referred_user_id = rs.referred_user_id;
    ELSIF rs.seller_expired_at IS NULL AND v_ok THEN
      UPDATE public.founder_referrals SET first_sale_at = coalesce(first_sale_at, v_paid), last_sale_at = greatest(coalesce(last_sale_at, v_paid), v_paid), seller_warn_stage = 0 WHERE referred_user_id = rs.referred_user_id;
      IF rs.first_sale_at IS NULL THEN UPDATE public.founders SET last_conversion_at = greatest(coalesce(last_conversion_at, v_paid), v_paid) WHERE user_id = rs.founder_id; END IF;
    END IF;
  END IF;
  PERFORM public.founder_reconcile_sale(_order_id, _at);
  IF v_bf IS NOT NULL THEN PERFORM public.founder_try_reactivate(v_bf, greatest(v_paid, _at)); END IF;
  IF v_sf IS NOT NULL AND v_sf IS DISTINCT FROM v_bf THEN PERFORM public.founder_try_reactivate(v_sf, greatest(v_paid, _at)); END IF;
  RETURN 'recorded';
END $$;

-- ---------- release: 30 days after the later of delivery and final commission reconciliation ----------
CREATE FUNCTION public.founder_release_due(_at timestamptz DEFAULT now()) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a public.founder_sale_allocations%ROWTYPE; fx jsonb; v_n integer := 0;
BEGIN
  FOR a IN SELECT * FROM public.founder_sale_allocations WHERE state = 'reconciled' AND released_at IS NULL AND release_at <= _at ORDER BY release_at, order_id LOOP
    PERFORM public.founder_reconcile_sale(a.order_id, _at);
    SELECT * INTO a FROM public.founder_sale_allocations WHERE order_id = a.order_id FOR UPDATE;
    IF a.state <> 'reconciled' OR a.released_at IS NOT NULL THEN CONTINUE; END IF;
    fx := public.founder_order_facts(a.order_id);
    IF coalesce((fx->>'dispute_open')::boolean, false) THEN CONTINUE; END IF;
    IF EXISTS (SELECT 1 FROM public.founder_cases c WHERE c.status = 'open' AND c.kind = 'fraud_investigation'
                AND (c.order_id = a.order_id OR c.founder_id IN (a.buyer_founder_id, a.seller_founder_id) OR c.referred_user_id IN (a.buyer_id, a.seller_id))) THEN CONTINUE; END IF;
    IF EXISTS (SELECT 1 FROM public.founders f WHERE f.user_id IN (a.buyer_founder_id, a.seller_founder_id) AND f.financial_status = 'fraud_hold') THEN CONTINUE; END IF;
    PERFORM public.founder_post('founder', a.seller_founder_id, NULL, a.order_id, 'seller', 'release', 'pending', 'available', a.seller_founder_cents, 'hold period ended', a.month, format('%s:seller:f:release', a.order_id));
    PERFORM public.founder_post('founder', a.buyer_founder_id, NULL, a.order_id, 'buyer', 'release', 'pending', 'available', a.buyer_founder_cents, 'hold period ended', a.month, format('%s:buyer:f:release', a.order_id));
    PERFORM public.founder_post('company', NULL, a.seller_founder_id, a.order_id, 'seller', 'company_release', 'provisional', 'reconciled', a.seller_company_cents, 'hold period ended', a.month, format('%s:seller:c:release', a.order_id));
    PERFORM public.founder_post('company', NULL, a.buyer_founder_id, a.order_id, 'buyer', 'company_release', 'provisional', 'reconciled', a.buyer_company_cents, 'hold period ended', a.month, format('%s:buyer:c:release', a.order_id));
    UPDATE public.founder_sale_allocations SET released_at = _at, updated_at = _at WHERE order_id = a.order_id;
    v_n := v_n + 1;
  END LOOP;
  RETURN v_n;
END $$;

-- ---------- referral inactivity: warnings at 30, 60 and 90 days, permanent expiry at 120 (purchases and sales separately) ----------
CREATE FUNCTION public.founder_inactivity_sweep(_at timestamptz DEFAULT now()) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.founder_program_settings%ROWTYPE; r public.founder_referrals%ROWTYPE; v_last timestamptz; v_days integer; v_stage integer; v_n integer := 0; v_who text; v_seller boolean;
BEGIN
  SELECT * INTO s FROM public.founder_program_settings;
  FOR r IN SELECT * FROM public.founder_referrals WHERE status = 'active' AND (buyer_expired_at IS NULL OR seller_expired_at IS NULL) FOR UPDATE LOOP
    v_who := '@' || coalesce(r.username_at_attribution, 'member');
    IF r.buyer_expired_at IS NULL THEN
      v_last := coalesce(r.last_purchase_at, r.attributed_at); v_days := floor(extract(epoch FROM (_at - v_last)) / 86400);
      IF _at >= v_last + make_interval(days => s.referral_expiry_days) THEN
        UPDATE public.founder_referrals SET buyer_expired_at = v_last + make_interval(days => s.referral_expiry_days) WHERE referred_user_id = r.referred_user_id;
        PERFORM public.founder_notify(r.founder_id, 'referral_expired', v_who || ' has not bought for ' || s.referral_expiry_days || ' days. Their purchases no longer earn for you. What you already earned is unchanged.', v_last + make_interval(days => s.referral_expiry_days), NULL);
        v_n := v_n + 1;
      ELSE
        v_stage := CASE WHEN v_days >= 90 THEN 3 WHEN v_days >= 60 THEN 2 WHEN v_days >= 30 THEN 1 ELSE 0 END;
        IF v_stage > r.buyer_warn_stage THEN
          UPDATE public.founder_referrals SET buyer_warn_stage = v_stage WHERE referred_user_id = r.referred_user_id;
          PERFORM public.founder_notify(r.founder_id, 'referral_inactive', v_who || ' has not bought for ' || (v_stage * 30) || ' days. Purchases stop earning for you after ' || s.referral_expiry_days || ' days without one.', NULL, NULL);
        END IF;
      END IF;
    END IF;
    IF r.seller_expired_at IS NULL THEN
      v_last := coalesce(r.last_sale_at, r.attributed_at); v_days := floor(extract(epoch FROM (_at - v_last)) / 86400);
      v_seller := r.first_sale_at IS NOT NULL OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = r.referred_user_id AND p.seller_status = 'approved');
      IF _at >= v_last + make_interval(days => s.referral_expiry_days) THEN
        UPDATE public.founder_referrals SET seller_expired_at = v_last + make_interval(days => s.referral_expiry_days) WHERE referred_user_id = r.referred_user_id;
        IF v_seller THEN PERFORM public.founder_notify(r.founder_id, 'referral_expired', v_who || ' has not sold for ' || s.referral_expiry_days || ' days. Their sales no longer earn for you. What you already earned is unchanged.', v_last + make_interval(days => s.referral_expiry_days), NULL); END IF;
        v_n := v_n + 1;
      ELSIF v_seller THEN
        v_stage := CASE WHEN v_days >= 90 THEN 3 WHEN v_days >= 60 THEN 2 WHEN v_days >= 30 THEN 1 ELSE 0 END;
        IF v_stage > r.seller_warn_stage THEN
          UPDATE public.founder_referrals SET seller_warn_stage = v_stage WHERE referred_user_id = r.referred_user_id;
          PERFORM public.founder_notify(r.founder_id, 'referral_inactive', v_who || ' has not sold for ' || (v_stage * 30) || ' days. Sales stop earning for you after ' || s.referral_expiry_days || ' days without one.', NULL, NULL);
        END IF;
      END IF;
    END IF;
  END LOOP;
  RETURN v_n;
END $$;

-- ---------- fraud: a voided referral never earned. Everything it produced is reversed, nothing goes to company savings. ----------
CREATE FUNCTION public.founder_void_referral(_referred uuid, _status text, _actor uuid, _reason text, _at timestamptz DEFAULT now()) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.founder_referrals%ROWTYPE; a public.founder_sale_allocations%ROWTYPE; v_n integer := 0; v_valid text[] := ARRAY['eligible','expired_referral','founder_ineligible'];
BEGIN
  IF NOT public.has_role(_actor, 'owner'::app_role) THEN RAISE EXCEPTION 'forbidden: owner role required'; END IF;
  IF _status NOT IN ('void_fraud','void_related') OR length(btrim(coalesce(_reason, ''))) < 5 THEN RAISE EXCEPTION 'a status and a reason are required'; END IF;
  SELECT * INTO r FROM public.founder_referrals WHERE referred_user_id = _referred FOR UPDATE;
  IF NOT FOUND OR r.status <> 'active' THEN RETURN 0; END IF;
  UPDATE public.founder_referrals SET status = _status, voided_at = _at, void_reason = _reason WHERE referred_user_id = _referred;
  FOR a IN SELECT * FROM public.founder_sale_allocations WHERE (buyer_id = _referred AND buyer_founder_id = r.founder_id) OR (seller_id = _referred AND seller_founder_id = r.founder_id) FOR UPDATE LOOP
    IF a.buyer_id = _referred AND a.buyer_state = 'same_founder' AND a.seller_id <> _referred THEN
      UPDATE public.founder_sale_allocations SET buyer_state = 'excluded_void' WHERE order_id = a.order_id;      -- the seller side stands on its own
    ELSIF a.buyer_id = _referred AND a.buyer_founder_id = r.founder_id AND a.buyer_state <> 'same_founder' THEN
      UPDATE public.founder_sale_allocations SET buyer_state = 'excluded_void', buyer_bps = 0, seller_divisor = 1 WHERE order_id = a.order_id;
    END IF;
    IF a.seller_id = _referred AND a.seller_founder_id = r.founder_id THEN
      IF a.buyer_state = 'same_founder' AND a.buyer_id <> _referred THEN   -- the buyer's own valid referral now carries the share
        UPDATE public.founder_sale_allocations SET seller_state = 'excluded_void', seller_bps = 0, buyer_state = a.seller_state, buyer_bps = a.seller_bps, buyer_divisor = 1 WHERE order_id = a.order_id;
      ELSE
        UPDATE public.founder_sale_allocations SET seller_state = 'excluded_void', seller_bps = 0, buyer_divisor = 1 WHERE order_id = a.order_id;
      END IF;
    END IF;
    PERFORM public.founder_reconcile_sale(a.order_id, _at);
    v_n := v_n + 1;
  END LOOP;
  PERFORM public.founder_log(_actor, 'referral_voided', _referred::text, jsonb_build_object('status', _status, 'reason', _reason, 'sales', v_n));
  RETURN v_n;
END $$;

-- ---------- withdrawals (off until payouts are approved; "simulated" never touches a provider) ----------
CREATE FUNCTION public.founder_request_withdrawal(_founder uuid, _amount bigint, _idem text, _simulated boolean DEFAULT false) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.founder_program_settings%ROWTYPE; f public.founders%ROWTYPE; v_av bigint; v_final boolean; v_id uuid;
BEGIN
  SELECT * INTO s FROM public.founder_program_settings;
  IF NOT s.payouts_enabled AND NOT _simulated THEN RETURN jsonb_build_object('ok', false, 'reason', 'payouts_off'); END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('founder_cap:' || _founder::text, 0));
  SELECT * INTO f FROM public.founders WHERE user_id = _founder FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_founder'); END IF;
  SELECT id INTO v_id FROM public.founder_withdrawals WHERE idem_key = _idem;
  IF FOUND THEN RETURN jsonb_build_object('ok', true, 'id', v_id, 'repeat', true); END IF;
  IF f.financial_status = 'fraud_hold' OR EXISTS (SELECT 1 FROM public.founder_cases c WHERE c.founder_id = _founder AND c.kind = 'fraud_investigation' AND c.status = 'open') THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'under_review'); END IF;
  IF f.identity_verified_at IS NULL OR f.tax_status <> 'verified' OR f.payout_verified_at IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'verification_required'); END IF;
  v_av := public.founder_balance('founder', _founder, 'available');
  IF _amount IS NULL OR _amount <= 0 OR _amount > v_av THEN RETURN jsonb_build_object('ok', false, 'reason', 'insufficient', 'available_cents', v_av); END IF;
  -- the minimum is waived only for the last legitimate payout after financial participation ended, and only for the whole balance
  v_final := f.financial_status = 'terminated' AND _amount = v_av AND public.founder_balance('founder', _founder, 'pending') = 0;
  IF _amount < s.withdrawal_min_cents AND NOT v_final THEN RETURN jsonb_build_object('ok', false, 'reason', 'below_minimum', 'minimum_cents', s.withdrawal_min_cents); END IF;
  INSERT INTO public.founder_withdrawals (founder_id, amount_cents, final_payout, simulated, idem_key) VALUES (_founder, _amount, v_final, _simulated, _idem) RETURNING id INTO v_id;
  PERFORM public.founder_post('founder', _founder, NULL, NULL, NULL, 'withdrawal_request', 'available', 'processing', _amount, CASE WHEN v_final THEN 'final payout' ELSE 'withdrawal' END, NULL, 'wd:' || v_id::text || ':request', _founder, NULL, NULL, v_id);
  RETURN jsonb_build_object('ok', true, 'id', v_id, 'final_payout', v_final);
END $$;

CREATE FUNCTION public.founder_settle_withdrawal(_id uuid, _outcome text, _provider_ref text, _actor uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE w public.founder_withdrawals%ROWTYPE; s public.founder_program_settings%ROWTYPE;
BEGIN
  SELECT * INTO s FROM public.founder_program_settings;
  SELECT * INTO w FROM public.founder_withdrawals WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_found'); END IF;
  IF w.status <> 'processing' THEN RETURN jsonb_build_object('ok', true, 'repeat', true, 'status', w.status); END IF;
  IF _outcome NOT IN ('paid','failed') THEN RAISE EXCEPTION 'outcome must be paid or failed'; END IF;
  IF _outcome = 'paid' AND length(btrim(coalesce(_provider_ref, ''))) < 4 THEN RETURN jsonb_build_object('ok', false, 'reason', 'provider_confirmation_required'); END IF;
  IF _outcome = 'paid' AND NOT w.simulated AND NOT s.payouts_enabled THEN RETURN jsonb_build_object('ok', false, 'reason', 'payouts_off'); END IF;
  UPDATE public.founder_withdrawals SET status = _outcome, provider_ref = _provider_ref, settled_at = now(), settled_by = _actor WHERE id = _id;
  IF _outcome = 'paid' THEN
    PERFORM public.founder_post('founder', w.founder_id, NULL, NULL, NULL, 'withdrawal_paid', 'processing', 'paid', w.amount_cents, 'provider confirmed', NULL, 'wd:' || _id::text || ':paid', _actor, _provider_ref, NULL, _id);
  ELSE
    PERFORM public.founder_post('founder', w.founder_id, NULL, NULL, NULL, 'withdrawal_failed', 'processing', 'available', w.amount_cents, 'payout failed: returned to available', NULL, 'wd:' || _id::text || ':failed', _actor, _provider_ref, NULL, _id);
  END IF;
  RETURN jsonb_build_object('ok', true, 'status', _outcome);
END $$;

-- ---------- company-owned PullBid Founder Account ----------
-- What each original founder's unearned share has contributed, and what of it is still held.
CREATE VIEW public.founder_company_sources WITH (security_invoker = true) AS
  SELECT l.source_founder_id, l.order_id, l.side, min(l.reason) FILTER (WHERE l.kind = 'company_contribution') AS reason, min(l.created_at) AS first_at,
    coalesce(sum(l.amount_cents) FILTER (WHERE l.kind = 'company_contribution'), 0)::bigint AS gross_cents,
    coalesce(sum(l.amount_cents) FILTER (WHERE l.kind = 'company_reversal'), 0)::bigint AS reversed_cents,
    (coalesce(sum(l.amount_cents) FILTER (WHERE l.to_bucket = 'provisional'), 0) - coalesce(sum(l.amount_cents) FILTER (WHERE l.from_bucket = 'provisional'), 0))::bigint AS provisional_cents,
    (coalesce(sum(l.amount_cents) FILTER (WHERE l.to_bucket = 'reconciled'), 0) - coalesce(sum(l.amount_cents) FILTER (WHERE l.from_bucket = 'reconciled'), 0))::bigint AS reconciled_cents,
    coalesce(sum(l.amount_cents) FILTER (WHERE l.kind = 'owner_transfer'), 0)::bigint AS transferred_cents
  FROM public.founder_ledger l WHERE l.account = 'company' GROUP BY l.source_founder_id, l.order_id, l.side;
REVOKE ALL ON public.founder_company_sources FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.founder_company_sources TO service_role;

CREATE FUNCTION public.founder_company_position() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH c AS (SELECT coalesce(sum(gross_cents), 0) g, coalesce(sum(reversed_cents), 0) r, coalesce(sum(provisional_cents), 0) p, coalesce(sum(reconciled_cents), 0) rc,
                    coalesce(sum(transferred_cents), 0) t, coalesce(sum(least(reconciled_cents, 0)), 0) neg FROM public.founder_company_sources),
       fl AS (SELECT coalesce(sum(cents) FILTER (WHERE bucket IN ('pending','available','processing')), 0) owed_to_founders,
                     coalesce(sum(least(cents, 0)) FILTER (WHERE bucket = 'available'), 0) founders_owe FROM public.founder_bucket_balances WHERE account = 'founder'),
       fu AS (SELECT coalesce(sum(amount_cents), 0) funded FROM public.founder_company_funding), s AS (SELECT emergency_floor_cents floor_c FROM public.founder_program_settings)
  SELECT jsonb_build_object('lifetime_gross_cents', c.g, 'lifetime_reversed_cents', c.r, 'lifetime_net_cents', c.g - c.r, 'provisional_cents', c.p, 'reconciled_cents', c.rc,
    'transferred_cents', c.t, 'deficit_cents', -c.neg, 'floor_cents', s.floor_c, 'free_cents', greatest(0, c.rc - s.floor_c), 'provider_funded_cents', fu.funded,
    'founder_liabilities_cents', fl.owed_to_founders - fl.founders_owe, 'founders_owe_cents', -fl.founders_owe,
    'unfunded_cents', greatest(0, c.rc + (fl.owed_to_founders - fl.founders_owe) - fu.funded))
  FROM c, fl, fu, s $$;

-- Owner only. Moves only reconciled, company-owned money above the emergency floor, oldest contribution first, and records which
-- original founder's unearned share each cent came from. In this draft every call is a simulation: it plans the move and moves nothing.
CREATE FUNCTION public.founder_company_transfer(_actor uuid, _amount bigint, _reason text, _idem text, _simulate boolean, _provider_ref text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.founder_program_settings%ROWTYPE; v_pos jsonb; v_free bigint; v_left bigint; v_take bigint; v_id uuid := gen_random_uuid(); v_plan jsonb := '[]'::jsonb; c record; v_funded bigint;
BEGIN
  IF NOT public.has_role(_actor, 'owner'::app_role) THEN RAISE EXCEPTION 'forbidden: owner role required'; END IF;
  IF length(btrim(coalesce(_reason, ''))) < 5 THEN RETURN jsonb_build_object('ok', false, 'reason', 'reason_required'); END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('founder_company_transfer', 0));
  IF EXISTS (SELECT 1 FROM public.founder_company_transfers WHERE idem_key = _idem) THEN
    RETURN (SELECT jsonb_build_object('ok', true, 'repeat', true, 'id', id, 'status', status, 'sources', sources) FROM public.founder_company_transfers WHERE idem_key = _idem);
  END IF;
  SELECT * INTO s FROM public.founder_program_settings;
  v_pos := public.founder_company_position(); v_free := (v_pos->>'free_cents')::bigint; v_funded := (v_pos->>'provider_funded_cents')::bigint;
  IF _amount IS NULL OR _amount <= 0 OR _amount > v_free THEN RETURN jsonb_build_object('ok', false, 'reason', 'exceeds_free_funds', 'free_cents', v_free); END IF;
  IF (v_pos->>'deficit_cents')::bigint > 0 THEN RETURN jsonb_build_object('ok', false, 'reason', 'deficit_must_be_resolved'); END IF;
  IF NOT _simulate THEN
    IF NOT s.payouts_enabled THEN RETURN jsonb_build_object('ok', false, 'reason', 'transfers_off'); END IF;
    IF length(btrim(coalesce(_provider_ref, ''))) < 4 THEN RETURN jsonb_build_object('ok', false, 'reason', 'provider_confirmation_required'); END IF;
    -- founder liabilities and the floor must stay covered by provider-confirmed money after the move
    IF v_funded - _amount < (v_pos->>'founder_liabilities_cents')::bigint + s.emergency_floor_cents THEN RETURN jsonb_build_object('ok', false, 'reason', 'would_touch_founder_liabilities'); END IF;
  END IF;
  v_left := _amount;
  FOR c IN SELECT * FROM public.founder_company_sources WHERE reconciled_cents > 0 ORDER BY first_at, order_id, side LOOP
    EXIT WHEN v_left <= 0;
    v_take := least(v_left, c.reconciled_cents); v_left := v_left - v_take;
    v_plan := v_plan || jsonb_build_object('source_founder_id', c.source_founder_id, 'order_id', c.order_id, 'side', c.side, 'reason', c.reason, 'cents', v_take);
    IF NOT _simulate THEN
      PERFORM public.founder_post('company', NULL, c.source_founder_id, c.order_id, c.side, 'owner_transfer', 'reconciled', 'transferred', v_take, _reason, NULL, format('xfer:%s:%s:%s', v_id, c.order_id, c.side), _actor, _provider_ref, v_id);
    END IF;
  END LOOP;
  IF v_left > 0 THEN RAISE EXCEPTION 'free funds changed during the transfer'; END IF;
  INSERT INTO public.founder_company_transfers (id, amount_cents, status, reason, free_before_cents, floor_cents, sources, idem_key, provider_ref, actor_id)
  VALUES (v_id, _amount, CASE WHEN _simulate THEN 'simulated' ELSE 'confirmed' END, _reason, v_free, s.emergency_floor_cents, v_plan, _idem, _provider_ref, _actor);
  PERFORM public.founder_log(_actor, CASE WHEN _simulate THEN 'company_transfer_simulated' ELSE 'company_transfer' END, v_id::text, jsonb_build_object('amount_cents', _amount, 'reason', _reason));
  RETURN jsonb_build_object('ok', true, 'id', v_id, 'status', CASE WHEN _simulate THEN 'simulated' ELSE 'confirmed' END, 'sources', v_plan);
END $$;

-- ---------- Owner settings (future only) and agreements ----------
CREATE FUNCTION public.founder_set_settings(_actor uuid, _patch jsonb, _reason text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE k text; v_allowed text[] := ARRAY['enrollment_open','referrals_enabled','earnings_enabled','payouts_enabled','spins_enabled','seller_bonus_enabled','buyer_credit_enabled','monthly_cap_cents',
  'withdrawal_min_cents','hold_days','qualify_referrals','qualify_purchasers','qualify_sellers','qualify_sales_cents','conversion_days','referral_expiry_days','attribution_window_days',
  'termination_notice_days','agreement_notice_days','emergency_floor_cents']; n public.founder_program_settings%ROWTYPE;
BEGIN
  IF NOT public.has_role(_actor, 'owner'::app_role) THEN RAISE EXCEPTION 'forbidden: owner role required'; END IF;
  IF length(btrim(coalesce(_reason, ''))) < 5 THEN RAISE EXCEPTION 'a reason is required'; END IF;
  FOR k IN SELECT jsonb_object_keys(_patch) LOOP IF NOT k = ANY(v_allowed) THEN RAISE EXCEPTION 'setting % cannot be changed', k; END IF; END LOOP;
  SELECT * INTO n FROM public.founder_program_settings FOR UPDATE;
  n := jsonb_populate_record(n, _patch);
  IF n.enrollment_open AND n.opened_at IS NULL THEN n.opened_at := now(); END IF;
  UPDATE public.founder_program_settings SET enrollment_open = n.enrollment_open, opened_at = n.opened_at, referrals_enabled = n.referrals_enabled, earnings_enabled = n.earnings_enabled,
    payouts_enabled = n.payouts_enabled, spins_enabled = n.spins_enabled, seller_bonus_enabled = n.seller_bonus_enabled, buyer_credit_enabled = n.buyer_credit_enabled,
    monthly_cap_cents = n.monthly_cap_cents, withdrawal_min_cents = n.withdrawal_min_cents, hold_days = n.hold_days, qualify_referrals = n.qualify_referrals,
    qualify_purchasers = n.qualify_purchasers, qualify_sellers = n.qualify_sellers, qualify_sales_cents = n.qualify_sales_cents, conversion_days = n.conversion_days,
    referral_expiry_days = n.referral_expiry_days, attribution_window_days = n.attribution_window_days, termination_notice_days = n.termination_notice_days,
    agreement_notice_days = n.agreement_notice_days, emergency_floor_cents = n.emergency_floor_cents, updated_by = _actor, update_reason = _reason WHERE id;
  RETURN to_jsonb(n);
END $$;

CREATE FUNCTION public.founder_publish_agreement(_actor uuid, _title text, _body text, _effective_at timestamptz, _now timestamptz DEFAULT now()) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.founder_program_settings%ROWTYPE; v_ver integer; f record; v_sha text;
BEGIN
  IF NOT public.has_role(_actor, 'owner'::app_role) THEN RAISE EXCEPTION 'forbidden: owner role required'; END IF;
  IF length(btrim(coalesce(_title, ''))) < 3 OR length(btrim(coalesce(_body, ''))) < 50 THEN RETURN jsonb_build_object('ok', false, 'reason', 'text_required'); END IF;
  SELECT * INTO s FROM public.founder_program_settings;
  PERFORM pg_advisory_xact_lock(hashtextextended('founder_agreement', 0));
  SELECT coalesce(max(version), 0) + 1 INTO v_ver FROM public.founder_agreement_versions;
  IF v_ver > 1 AND _effective_at < _now + make_interval(days => s.agreement_notice_days) THEN RETURN jsonb_build_object('ok', false, 'reason', 'notice_too_short', 'days', s.agreement_notice_days); END IF;
  IF v_ver > 1 AND _effective_at <= (SELECT max(effective_at) FROM public.founder_agreement_versions) THEN RETURN jsonb_build_object('ok', false, 'reason', 'must_follow_previous_version'); END IF;
  v_sha := encode(sha256(convert_to(_body, 'UTF8')), 'hex');
  INSERT INTO public.founder_agreement_versions (version, title, body, body_sha256, published_at, effective_at, published_by) VALUES (v_ver, _title, _body, v_sha, _now, _effective_at, _actor);
  IF v_ver > 1 THEN
    FOR f IN SELECT user_id FROM public.founders WHERE financial_status <> 'terminated' LOOP
      PERFORM public.founder_notify(f.user_id, 'agreement_change', 'Updated Founder terms (version ' || v_ver || ') take effect on ' || to_char(_effective_at AT TIME ZONE 'America/New_York', 'Mon DD, YYYY') || ' (Eastern). Review and accept them to keep earning after that date. Nothing already earned changes.', _effective_at, NULL);
    END LOOP;
  END IF;
  PERFORM public.founder_log(_actor, 'agreement_published', v_ver::text, jsonb_build_object('effective_at', _effective_at, 'sha256', v_sha));
  RETURN jsonb_build_object('ok', true, 'version', v_ver, 'sha256', v_sha);
END $$;

CREATE FUNCTION public.founder_decide_agreement(_founder uuid, _version integer, _decision text, _evidence jsonb, _at timestamptz DEFAULT now()) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v public.founder_agreement_versions%ROWTYPE;
BEGIN
  IF _decision NOT IN ('accepted','declined') THEN RAISE EXCEPTION 'decision must be accepted or declined'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.founders WHERE user_id = _founder) THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_founder'); END IF;
  SELECT * INTO v FROM public.founder_agreement_versions WHERE version = _version;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'unknown_version'); END IF;
  INSERT INTO public.founder_agreement_decisions (founder_id, version, decision, decided_at, body_sha256, evidence) VALUES (_founder, _version, _decision, _at, v.body_sha256, coalesce(_evidence, '{}'::jsonb));
  PERFORM public.founder_log(_founder, 'agreement_' || _decision, _version::text, '{}'::jsonb);
  RETURN jsonb_build_object('ok', true);
END $$;

-- Owner decisions on a founder: immediate hold for fraud or security (with a case), lifting it, and reinstatement after termination.
CREATE FUNCTION public.founder_owner_action(_actor uuid, _founder uuid, _action text, _reason text, _at timestamptz DEFAULT now()) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE f public.founders%ROWTYPE; v_prev text;
BEGIN
  IF NOT public.has_role(_actor, 'owner'::app_role) THEN RAISE EXCEPTION 'forbidden: owner role required'; END IF;
  IF length(btrim(coalesce(_reason, ''))) < 5 THEN RETURN jsonb_build_object('ok', false, 'reason', 'reason_required'); END IF;
  SELECT * INTO f FROM public.founders WHERE user_id = _founder FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_founder'); END IF;
  IF _action = 'fraud_hold' THEN
    IF f.financial_status = 'fraud_hold' THEN RETURN jsonb_build_object('ok', true, 'repeat', true); END IF;
    INSERT INTO public.founder_cases (kind, founder_id, summary, opened_by, opened_at) VALUES ('fraud_investigation', _founder, _reason, _actor, _at);
    PERFORM public.founder_set_status(_founder, 'fraud_hold', _at, 'held for review (was ' || f.financial_status || ')', _actor, NULL);
    PERFORM public.founder_notify(_founder, 'under_review', 'Your Founder earnings are under review. Releases and withdrawals are paused until it is decided. You can respond from your Founder dashboard.', _at, NULL);
  ELSIF _action = 'clear_hold' THEN
    IF f.financial_status <> 'fraud_hold' THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_on_hold'); END IF;
    SELECT e.from_status INTO v_prev FROM public.founder_status_events e WHERE e.founder_id = _founder AND e.to_status = 'fraud_hold' ORDER BY e.id DESC LIMIT 1;
    UPDATE public.founder_cases SET status = 'cleared', resolution = _reason, decided_by = _actor, decided_at = _at WHERE founder_id = _founder AND kind = 'fraud_investigation' AND status = 'open';
    PERFORM public.founder_set_status(_founder, coalesce(v_prev, 'active'), _at, 'review cleared', _actor, NULL);
    PERFORM public.founder_notify(_founder, 'review_cleared', 'The review of your Founder earnings is closed with no action. Releases and withdrawals continue.', _at, NULL);
  ELSIF _action = 'terminate_fraud' THEN
    UPDATE public.founder_cases SET status = 'confirmed', resolution = _reason, decided_by = _actor, decided_at = _at WHERE founder_id = _founder AND kind = 'fraud_investigation' AND status = 'open';
    PERFORM public.founder_set_status(_founder, 'terminated', _at, 'ended for confirmed fraud or misconduct', _actor, NULL);
    PERFORM public.founder_notify(_founder, 'terminated', 'Your Founder financial participation has ended after a review. You can dispute this decision from your Founder dashboard.', _at, NULL);
  ELSIF _action = 'reinstate' THEN
    IF f.financial_status <> 'terminated' THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_terminated'); END IF;
    UPDATE public.founder_cases SET status = 'granted', resolution = _reason, decided_by = _actor, decided_at = _at WHERE founder_id = _founder AND kind = 'reinstatement_request' AND status = 'open';
    PERFORM public.founder_set_status(_founder, 'active', _at, 'reinstated by the Owner', _actor, NULL);
    PERFORM public.founder_notify(_founder, 'reinstated', 'Your Founder earnings are reinstated from now. Sales made while participation was ended are not paid.', _at, NULL);
  ELSIF _action = 'revoke_recognition' THEN
    UPDATE public.founders SET recognition_revoked_at = _at, recognition_revoked_reason = _reason WHERE user_id = _founder;
  ELSIF _action = 'restore_recognition' THEN
    UPDATE public.founders SET recognition_revoked_at = NULL, recognition_revoked_reason = NULL WHERE user_id = _founder;
  ELSE RAISE EXCEPTION 'unknown action %', _action;
  END IF;
  PERFORM public.founder_log(_actor, 'owner_' || _action, _founder::text, jsonb_build_object('reason', _reason));
  RETURN jsonb_build_object('ok', true);
END $$;

-- ---------- proof that the books agree ----------
CREATE FUNCTION public.founder_integrity() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH a AS (SELECT coalesce(sum(buyer_founder_cents + seller_founder_cents), 0) f, coalesce(sum(buyer_company_cents + seller_company_cents), 0) c FROM public.founder_sale_allocations),
       l AS (SELECT coalesce(sum(amount_cents) FILTER (WHERE kind = 'accrual'), 0) - coalesce(sum(amount_cents) FILTER (WHERE kind = 'reversal'), 0) f,
                    coalesce(sum(amount_cents) FILTER (WHERE kind = 'company_contribution'), 0) - coalesce(sum(amount_cents) FILTER (WHERE kind = 'company_reversal'), 0) c FROM public.founder_ledger),
       b AS (SELECT coalesce(sum(cents) FILTER (WHERE account = 'founder'), 0) f, coalesce(sum(cents) FILTER (WHERE account = 'company'), 0) c,
                    count(*) FILTER (WHERE account = 'founder' AND bucket = 'available' AND cents < 0) neg FROM public.founder_bucket_balances),
       o AS (SELECT count(*) n FROM public.founder_sale_allocations x WHERE x.buyer_founder_cents + x.buyer_company_cents + x.seller_founder_cents + x.seller_company_cents > x.final_commission_cents / 10),
       m AS (SELECT count(*) n FROM (SELECT f.user_id, x.month FROM public.founders f JOIN public.founder_sale_allocations x ON f.user_id IN (x.buyer_founder_id, x.seller_founder_id)
                                      GROUP BY f.user_id, x.month HAVING public.founder_month_earned(f.user_id, x.month) > (SELECT monthly_cap_cents FROM public.founder_program_settings)) q)
  SELECT jsonb_build_object('founder_sales_cents', a.f, 'founder_ledger_cents', l.f, 'company_sales_cents', a.c, 'company_ledger_cents', l.c,
    'founder_balances_cents', b.f, 'company_balances_cents', b.c, 'founders_owing', b.neg, 'sales_over_ten_percent', o.n, 'months_over_cap', m.n, 'chain', public.founder_ledger_verify(),
    'balanced', a.f = l.f AND a.c = l.c AND b.f = l.f AND b.c = l.c AND o.n = 0 AND m.n = 0 AND (public.founder_ledger_verify()->>'ok')::boolean)
  FROM a, l, b, o, m $$;

-- Daily pass: re-read every sale still open, release what is due, apply inactivity and month-end. Does nothing while earnings are off.
CREATE FUNCTION public.founder_daily_reconcile(_at timestamptz DEFAULT now()) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.founder_program_settings%ROWTYPE; a record; v_changed integer := 0; v_rel integer; v_exp integer; v_term integer; v_eval integer := 0; v_m date;
BEGIN
  SELECT * INTO s FROM public.founder_program_settings;
  IF NOT s.earnings_enabled THEN RETURN jsonb_build_object('ran', false, 'reason', 'off'); END IF;
  FOR a IN SELECT order_id FROM public.founder_sale_allocations WHERE state <> 'reversed' AND (released_at IS NULL OR released_at > _at - interval '180 days') ORDER BY paid_at LOOP
    IF public.founder_reconcile_sale(a.order_id, _at) = 'changed' THEN v_changed := v_changed + 1; END IF;
  END LOOP;
  v_rel := public.founder_release_due(_at);
  v_exp := public.founder_inactivity_sweep(_at);
  v_m := (public.founder_month(_at) - interval '1 month')::date;
  IF s.opened_at IS NOT NULL AND public.founder_month_start(v_m) >= public.founder_month_start(public.founder_month(s.opened_at)) THEN v_eval := public.founder_evaluate_month(v_m, _at); END IF;
  v_term := public.founder_apply_terminations(_at);
  RETURN jsonb_build_object('ran', true, 'sales_changed', v_changed, 'released', v_rel, 'referral_sides_expired', v_exp, 'founders_evaluated', v_eval, 'terminated', v_term, 'integrity', public.founder_integrity());
END $$;

-- ---------- order events: recorded as they happen; can never block or change an order ----------
CREATE FUNCTION public.founder_order_event() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT coalesce((SELECT earnings_enabled FROM public.founder_program_settings), false) THEN RETURN NULL; END IF;
  BEGIN
    PERFORM public.founder_record_sale(NEW.id, now());
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'founder program skipped order %: %', NEW.id, SQLERRM;
  END;
  RETURN NULL;
END $$;
CREATE TRIGGER zzzzz_founder_order_event AFTER INSERT OR UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION public.founder_order_event();
CREATE FUNCTION public.founder_commission_event() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.order_id IS NULL OR NOT coalesce((SELECT earnings_enabled FROM public.founder_program_settings), false) THEN RETURN NULL; END IF;
  BEGIN PERFORM public.founder_reconcile_sale(NEW.order_id, now()); EXCEPTION WHEN OTHERS THEN RAISE WARNING 'founder program skipped commission change for %: %', NEW.order_id, SQLERRM; END;
  RETURN NULL;
END $$;
CREATE TRIGGER zz_founder_commission_event AFTER INSERT OR UPDATE ON public.seller_commission_allocations FOR EACH ROW EXECUTE FUNCTION public.founder_commission_event();
CREATE TRIGGER zz_founder_commission_event AFTER INSERT ON public.seller_commission_adjustments FOR EACH ROW EXECUTE FUNCTION public.founder_commission_event();

-- ---------- recognition: the Founder badge joins the one place every profile badge comes from ----------
CREATE OR REPLACE FUNCTION public.get_profile_badges(_user_id uuid)
 RETURNS TABLE(badge text, label text, tier text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _p record; _role text; _f record;
BEGIN
  SELECT r.role::text INTO _role FROM public.user_roles r WHERE r.user_id = _user_id
    AND r.role IN ('owner','admin','moderator','support')
    ORDER BY array_position(ARRAY['owner','admin','moderator','support'], r.role::text) LIMIT 1;
  IF _role IS NOT NULL THEN
    badge := _role; label := initcap(_role); tier := 'staff'; RETURN NEXT;
  END IF;
  SELECT verification_status, live_verified, seller_status INTO _p FROM public.profiles WHERE id = _user_id;
  IF _p.verification_status IN ('approved','verified') OR coalesce(_p.live_verified,false) THEN
    badge := 'verified'; label := 'Verified'; tier := 'identity'; RETURN NEXT;
  END IF;
  IF _p.seller_status = 'approved' THEN
    badge := 'approved_seller'; label := 'Approved Seller'; tier := 'seller'; RETURN NEXT;
  END IF;
  IF EXISTS (SELECT 1 FROM public.seller_badge_status s WHERE s.seller_id = _user_id AND s.trusted_active) THEN
    badge := 'trusted_seller'; label := 'Trusted Seller'; tier := 'trusted'; RETURN NEXT;
  END IF;
  SELECT fo.founder_no, fo.tier AS founder_tier INTO _f FROM public.founders fo WHERE fo.user_id = _user_id AND fo.recognition_revoked_at IS NULL;
  IF _f.founder_no IS NOT NULL THEN
    badge := 'founder_' || _f.founder_tier; label := initcap(_f.founder_tier) || ' Founder #' || _f.founder_no; tier := 'founder'; RETURN NEXT;
  END IF;
  RETURN;
END $function$;

-- Everything above is reachable only by the server.
REVOKE ALL ON FUNCTION public.founder_append_only() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.founder_append_only() TO service_role;
REVOKE ALL ON FUNCTION public.founder_keep_records() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.founder_keep_records() TO service_role;
REVOKE ALL ON FUNCTION public.founder_settings_history() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.founder_settings_history() TO service_role;
REVOKE ALL ON FUNCTION public.founder_ledger_hash_text(public.founder_ledger) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.founder_ledger_hash_text(public.founder_ledger) TO service_role;
REVOKE ALL ON FUNCTION public.founder_ledger_chain() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.founder_ledger_chain() TO service_role;
REVOKE ALL ON FUNCTION public.founder_ledger_verify() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.founder_ledger_verify() TO service_role;
REVOKE ALL ON FUNCTION public.founder_tier(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.founder_tier(integer) TO service_role;
REVOKE ALL ON FUNCTION public.founder_tier_bps(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.founder_tier_bps(text) TO service_role;
REVOKE ALL ON FUNCTION public.founder_tier_spins(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.founder_tier_spins(text) TO service_role;
REVOKE ALL ON FUNCTION public.founder_month(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.founder_month(timestamptz) TO service_role;
REVOKE ALL ON FUNCTION public.founder_month_start(date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.founder_month_start(date) TO service_role;
REVOKE ALL ON FUNCTION public.founder_log(uuid, text, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.founder_log(uuid, text, text, jsonb) TO service_role;
REVOKE ALL ON FUNCTION public.founder_notify(uuid, text, text, timestamptz, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.founder_notify(uuid, text, text, timestamptz, date) TO service_role;
REVOKE ALL ON FUNCTION public.founder_related(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.founder_related(uuid, uuid) TO service_role;
REVOKE ALL ON FUNCTION public.founder_status_at(uuid, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.founder_status_at(uuid, timestamptz) TO service_role;
REVOKE ALL ON FUNCTION public.founder_agreement_in_force(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.founder_agreement_in_force(timestamptz) TO service_role;
REVOKE ALL ON FUNCTION public.founder_agreement_ok(uuid, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.founder_agreement_ok(uuid, timestamptz) TO service_role;
REVOKE ALL ON FUNCTION public.founder_can_earn(uuid, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.founder_can_earn(uuid, timestamptz) TO service_role;
REVOKE ALL ON FUNCTION public.founder_balance(text, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.founder_balance(text, uuid, text) TO service_role;
REVOKE ALL ON FUNCTION public.founder_month_earned(uuid, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.founder_month_earned(uuid, date) TO service_role;
REVOKE ALL ON FUNCTION public.founder_post(text, uuid, uuid, uuid, text, text, text, text, bigint, text, date, text, uuid, text, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.founder_post(text, uuid, uuid, uuid, text, text, text, text, bigint, text, date, text, uuid, text, uuid, uuid) TO service_role;
REVOKE ALL ON FUNCTION public.founder_order_facts(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.founder_order_facts(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.founder_set_status(uuid, text, timestamptz, text, uuid, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.founder_set_status(uuid, text, timestamptz, text, uuid, date) TO service_role;
REVOKE ALL ON FUNCTION public.founder_join(uuid, text[], uuid[], integer, jsonb, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.founder_join(uuid, text[], uuid[], integer, jsonb, timestamptz) TO service_role;
REVOKE ALL ON FUNCTION public.founder_month_metrics(uuid, date, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.founder_month_metrics(uuid, date, timestamptz) TO service_role;
REVOKE ALL ON FUNCTION public.founder_try_reactivate(uuid, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.founder_try_reactivate(uuid, timestamptz) TO service_role;
REVOKE ALL ON FUNCTION public.founder_evaluate_month(date, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.founder_evaluate_month(date, timestamptz) TO service_role;
REVOKE ALL ON FUNCTION public.founder_apply_terminations(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.founder_apply_terminations(timestamptz) TO service_role;
REVOKE ALL ON FUNCTION public.founder_attribute(uuid, text, text[], uuid[], timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.founder_attribute(uuid, text, text[], uuid[], timestamptz) TO service_role;
REVOKE ALL ON FUNCTION public.founder_side(public.founder_referrals, text, uuid, uuid, timestamptz, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.founder_side(public.founder_referrals, text, uuid, uuid, timestamptz, integer) TO service_role;
REVOKE ALL ON FUNCTION public.founder_reconcile_sale(uuid, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.founder_reconcile_sale(uuid, timestamptz) TO service_role;
REVOKE ALL ON FUNCTION public.founder_record_sale(uuid, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.founder_record_sale(uuid, timestamptz) TO service_role;
REVOKE ALL ON FUNCTION public.founder_release_due(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.founder_release_due(timestamptz) TO service_role;
REVOKE ALL ON FUNCTION public.founder_inactivity_sweep(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.founder_inactivity_sweep(timestamptz) TO service_role;
REVOKE ALL ON FUNCTION public.founder_void_referral(uuid, text, uuid, text, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.founder_void_referral(uuid, text, uuid, text, timestamptz) TO service_role;
REVOKE ALL ON FUNCTION public.founder_request_withdrawal(uuid, bigint, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.founder_request_withdrawal(uuid, bigint, text, boolean) TO service_role;
REVOKE ALL ON FUNCTION public.founder_settle_withdrawal(uuid, text, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.founder_settle_withdrawal(uuid, text, text, uuid) TO service_role;
REVOKE ALL ON FUNCTION public.founder_company_position() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.founder_company_position() TO service_role;
REVOKE ALL ON FUNCTION public.founder_company_transfer(uuid, bigint, text, text, boolean, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.founder_company_transfer(uuid, bigint, text, text, boolean, text) TO service_role;
REVOKE ALL ON FUNCTION public.founder_set_settings(uuid, jsonb, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.founder_set_settings(uuid, jsonb, text) TO service_role;
REVOKE ALL ON FUNCTION public.founder_publish_agreement(uuid, text, text, timestamptz, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.founder_publish_agreement(uuid, text, text, timestamptz, timestamptz) TO service_role;
REVOKE ALL ON FUNCTION public.founder_decide_agreement(uuid, integer, text, jsonb, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.founder_decide_agreement(uuid, integer, text, jsonb, timestamptz) TO service_role;
REVOKE ALL ON FUNCTION public.founder_owner_action(uuid, uuid, text, text, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.founder_owner_action(uuid, uuid, text, text, timestamptz) TO service_role;
REVOKE ALL ON FUNCTION public.founder_integrity() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.founder_integrity() TO service_role;
REVOKE ALL ON FUNCTION public.founder_daily_reconcile(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.founder_daily_reconcile(timestamptz) TO service_role;
REVOKE ALL ON FUNCTION public.founder_order_event() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.founder_order_event() TO service_role;
REVOKE ALL ON FUNCTION public.founder_commission_event() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.founder_commission_event() TO service_role;
