-- =============================================================================
-- UNAPPLIED REVIEW CANDIDATE — Tax/refund Stage 2 addendum: seller reserve-hold
-- records (Dec 4 2026). Layered on migration.sql in this folder (refund_recovery_cases,
-- also unapplied). Apply to the shared database ONLY after separate, explicit owner
-- approval. Not in any migrations folder.
--
-- What it adds: one hold record per refund case whose seller share could not be taken
-- back (or whose take-back left the seller's Stripe balance below zero). The record is
-- written by the database itself whenever the server saves the case, so a case with a
-- debt can never exist without its hold, and the hold closes only when the case shows
-- nothing is owed any more. There is no forgiveness path: a hold is never deleted and
-- its owed amount is only ever what the case says.
--
-- NOT touched: profiles.balance_cents, profiles.payout_hold, account_holds,
-- hold_recoveries, orders, payout tables, or any existing row. This candidate records
-- the hold; using it to pause real seller releases is a later, separately approved step.
-- =============================================================================
BEGIN;

DO $preflight$
BEGIN
  IF to_regclass('public.refund_recovery_cases') IS NULL THEN
    RAISE EXCEPTION 'preflight: apply refund-reversal-first/migration.sql first';
  END IF;
  IF to_regclass('public.refund_recovery_holds') IS NOT NULL THEN
    RAISE EXCEPTION 'preflight: stage 2 reserve holds already applied';
  END IF;
END
$preflight$;

CREATE TABLE public.refund_recovery_holds (
  case_key text PRIMARY KEY REFERENCES public.refund_recovery_cases(case_key) ON DELETE RESTRICT,
  environment text NOT NULL CHECK (environment IN ('sandbox','live')),
  order_id uuid NOT NULL,
  seller_id uuid NOT NULL,
  status text NOT NULL CHECK (status IN ('active','recovered')),
  -- what the seller owes for this case right now (unrecovered share + negative Stripe balance)
  owed_cents bigint NOT NULL CHECK (owed_cents >= 0),
  -- the largest amount ever owed on this case, kept for the audit trail
  peak_owed_cents bigint NOT NULL CHECK (peak_owed_cents >= 0),
  opened_at timestamptz NOT NULL DEFAULT now(),
  recovered_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT active_hold_owes CHECK (status <> 'active' OR (owed_cents > 0 AND recovered_at IS NULL)),
  CONSTRAINT recovered_hold_clear CHECK (status <> 'recovered' OR (owed_cents = 0 AND recovered_at IS NOT NULL)),
  CONSTRAINT peak_covers_owed CHECK (peak_owed_cents >= owed_cents)
);
CREATE INDEX refund_recovery_holds_seller_active_idx ON public.refund_recovery_holds (seller_id, environment) WHERE status = 'active';

REVOKE ALL ON public.refund_recovery_holds FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.refund_recovery_holds TO authenticated;
GRANT SELECT ON public.refund_recovery_holds TO service_role;   -- written only by the trigger below
ALTER TABLE public.refund_recovery_holds ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Seller reads own refund holds" ON public.refund_recovery_holds FOR SELECT TO authenticated
  USING (seller_id = auth.uid());
CREATE POLICY "Staff read refund holds" ON public.refund_recovery_holds FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'owner'));

-- Keeps the hold in step with its case, inside the same transaction as the case save.
CREATE FUNCTION public.refund_recovery_sync_hold() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  _owed bigint := NEW.seller_debt_cents + NEW.seller_negative_balance_cents;
BEGIN
  IF _owed > 0 THEN
    INSERT INTO public.refund_recovery_holds (case_key, environment, order_id, seller_id, status, owed_cents, peak_owed_cents)
    VALUES (NEW.case_key, NEW.environment, NEW.order_id, NEW.seller_id, 'active', _owed, _owed)
    ON CONFLICT (case_key) DO UPDATE
      SET status = 'active', owed_cents = EXCLUDED.owed_cents,
          peak_owed_cents = GREATEST(public.refund_recovery_holds.peak_owed_cents, EXCLUDED.owed_cents),
          recovered_at = NULL, updated_at = now();
  ELSE
    UPDATE public.refund_recovery_holds
       SET status = 'recovered', owed_cents = 0, recovered_at = COALESCE(recovered_at, now()), updated_at = now()
     WHERE case_key = NEW.case_key AND status = 'active';
  END IF;
  RETURN NULL;
END;
$function$;
REVOKE ALL ON FUNCTION public.refund_recovery_sync_hold() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER refund_recovery_cases_sync_hold
  AFTER INSERT OR UPDATE OF seller_debt_cents, seller_negative_balance_cents ON public.refund_recovery_cases
  FOR EACH ROW EXECUTE FUNCTION public.refund_recovery_sync_hold();

-- A hold is a permanent record: it is never deleted, and only the trigger above writes it.
CREATE FUNCTION public.refund_recovery_holds_guard() RETURNS trigger
 LANGUAGE plpgsql SET search_path TO 'public' AS $function$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'refund holds are permanent records' USING ERRCODE = '42501'; END IF;
  IF NEW.case_key <> OLD.case_key OR NEW.seller_id <> OLD.seller_id OR NEW.order_id <> OLD.order_id OR NEW.environment <> OLD.environment THEN
    RAISE EXCEPTION 'refund hold identity cannot change' USING ERRCODE = '42501';
  END IF;
  IF NEW.peak_owed_cents < OLD.peak_owed_cents THEN RAISE EXCEPTION 'peak owed cannot go down' USING ERRCODE = '42501'; END IF;
  RETURN NEW;
END;
$function$;
CREATE TRIGGER refund_recovery_holds_guard BEFORE UPDATE OR DELETE ON public.refund_recovery_holds
  FOR EACH ROW EXECUTE FUNCTION public.refund_recovery_holds_guard();

-- Server-side read used before a seller release: what does this seller still owe on refunds?
CREATE FUNCTION public.refund_recovery_owed_cents(_seller_id uuid, _environment text) RETURNS bigint
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS
$$ SELECT COALESCE(sum(owed_cents), 0)::bigint FROM public.refund_recovery_holds
    WHERE seller_id = _seller_id AND environment = _environment AND status = 'active' $$;
REVOKE ALL ON FUNCTION public.refund_recovery_owed_cents(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refund_recovery_owed_cents(uuid, text) TO service_role;

COMMIT;
