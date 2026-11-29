-- ============================================================================
-- Migration: 0068_dispute_v7_upgrade_and_security.sql  (FRESH-SCHEMA ADAPTATION)
-- Upgrades the ACTUAL Main schema (public.disputes only, no V5 child tables)
-- to the V7 dispute architecture. NOT byte-identical to the tested V7 artifact.
--   Part A: ../v5_actual.sql verbatim
--           (sha256 7ccae96203ac049ff815ad3e6bb5cab5786b9352cbfa286d36c309a655b27949)
--   Part B: ../0066_dispute_v7_upgrade_and_security.sql verbatim except its
--           top-level "BEGIN;" and "COMMIT;" lines (runner owns the transaction)
--           (sha256 cefa079c7ac69b84985e929cdcea6fffa8f351bd41991136de9821c7aad0a855)
--   Part C: part_c_app_compat.sql (new): existing-app compatibility RPCs and the
--           pre-existing track_dispute_audit enum-cast fix.
-- All parts run in ONE transaction.
-- ============================================================================

-- ===== Part A: V5 baseline (verbatim) =====
-- =====================================================================
-- PULLBID LIVE - V5 COMPLETE DISPUTE, APPEALS, PRIVACY & PAYOUT MIGRATION
-- =====================================================================

-- 1. COMPATIBILITY UPGRADES ON EXISTING public.disputes
ALTER TABLE public.disputes
    ADD COLUMN IF NOT EXISTS buyer_id uuid,
    ADD COLUMN IF NOT EXISTS seller_id uuid,
    ADD COLUMN IF NOT EXISTS initial_decision text CHECK (initial_decision IN ('buyer_favored', 'seller_favored', 'split', 'dismissed', 'no_fault_refund')),
    ADD COLUMN IF NOT EXISTS initial_decision_by uuid,
    ADD COLUMN IF NOT EXISTS initial_decision_at timestamptz,
    ADD COLUMN IF NOT EXISTS initial_decision_note text,
    ADD COLUMN IF NOT EXISTS buyer_appeal_count integer NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS seller_appeal_count integer NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS buyer_appeal_waived boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS buyer_appeal_waived_at timestamptz,
    ADD COLUMN IF NOT EXISTS seller_appeal_waived boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS seller_appeal_waived_at timestamptz,
    ADD COLUMN IF NOT EXISTS is_reopened boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS active_investigation_id uuid,
    ADD COLUMN IF NOT EXISTS closed_at timestamptz,
    ADD COLUMN IF NOT EXISTS closed_by uuid,
    ADD COLUMN IF NOT EXISTS closure_event_id uuid;

-- Backfill buyer_id and seller_id from orders and existing dispute data
UPDATE public.disputes d
SET buyer_id = COALESCE(d.buyer_id, o.buyer_id, d.reporter_id),
    seller_id = COALESCE(d.seller_id, o.seller_id, d.reported_user_id)
FROM public.orders o
WHERE d.order_id = o.id AND (d.buyer_id IS NULL OR d.seller_id IS NULL);

UPDATE public.disputes SET buyer_id = reporter_id WHERE buyer_id IS NULL;
UPDATE public.disputes SET seller_id = reported_user_id WHERE seller_id IS NULL;

-- 2. PHASE 2 TABLES

-- A. dispute_initial_decisions (Audit table for initial decisions)
CREATE TABLE IF NOT EXISTS public.dispute_initial_decisions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    dispute_id uuid NOT NULL REFERENCES public.disputes(id) ON DELETE CASCADE,
    decision text NOT NULL CHECK (decision IN ('buyer_favored', 'seller_favored', 'split', 'dismissed', 'no_fault_refund')),
    decided_by uuid NOT NULL,
    decided_at timestamptz NOT NULL DEFAULT now(),
    public_explanation text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

-- B. dispute_appeals (Submission table with controlled mutable workflow status)
CREATE TABLE IF NOT EXISTS public.dispute_appeals (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    dispute_id uuid NOT NULL REFERENCES public.disputes(id) ON DELETE CASCADE,
    appellant_id uuid NOT NULL,
    party text NOT NULL CHECK (party IN ('buyer', 'seller')),
    appeal_level integer NOT NULL CHECK (appeal_level BETWEEN 1 AND 3),
    submission_reason text NOT NULL,
    evidence_urls text[] NOT NULL DEFAULT '{}',
    status text NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'assigned', 'under_review', 'decided', 'dismissed')),
    assigned_reviewer_id uuid,
    assigned_at timestamptz,
    decision_id uuid,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT dispute_appeals_party_level_uniq UNIQUE (dispute_id, party, appeal_level)
);

-- C. dispute_appeal_decisions (Audit table for appeal decisions; internal_notes REMOVED)
CREATE TABLE IF NOT EXISTS public.dispute_appeal_decisions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    appeal_id uuid NOT NULL REFERENCES public.dispute_appeals(id) ON DELETE CASCADE,
    dispute_id uuid NOT NULL REFERENCES public.disputes(id) ON DELETE CASCADE,
    reviewer_id uuid NOT NULL,
    reviewer_role text NOT NULL CHECK (reviewer_role IN ('admin', 'moderator', 'owner')),
    appeal_level integer NOT NULL CHECK (appeal_level BETWEEN 1 AND 3),
    outcome text NOT NULL CHECK (outcome IN ('upheld', 'overturned', 'modified', 'remanded')),
    public_explanation text NOT NULL,
    decided_at timestamptz NOT NULL DEFAULT now(),
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT dispute_appeal_decisions_appeal_uniq UNIQUE (appeal_id)
);

-- D. dispute_reviewer_assignments (Audit table for reviewer assignments)
CREATE TABLE IF NOT EXISTS public.dispute_reviewer_assignments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    appeal_id uuid NOT NULL REFERENCES public.dispute_appeals(id) ON DELETE CASCADE,
    dispute_id uuid NOT NULL REFERENCES public.disputes(id) ON DELETE CASCADE,
    reviewer_id uuid NOT NULL,
    assigned_by uuid NOT NULL,
    assignment_level integer NOT NULL CHECK (assignment_level BETWEEN 1 AND 3),
    action text NOT NULL CHECK (action IN ('assigned', 'reassigned')),
    assigned_at timestamptz NOT NULL DEFAULT now(),
    created_at timestamptz NOT NULL DEFAULT now()
);

-- E. dispute_appeal_waivers (Audit table for voluntary waivers)
CREATE TABLE IF NOT EXISTS public.dispute_appeal_waivers (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    dispute_id uuid NOT NULL REFERENCES public.disputes(id) ON DELETE CASCADE,
    waived_by uuid NOT NULL,
    party text NOT NULL CHECK (party IN ('buyer', 'seller')),
    waived_at timestamptz NOT NULL DEFAULT now(),
    remaining_appeals_forfeited integer NOT NULL CHECK (remaining_appeals_forfeited >= 0),
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT dispute_appeal_waivers_party_uniq UNIQUE (dispute_id, party)
);

-- F. dispute_closure_events (Audit table for formal closure events)
CREATE TABLE IF NOT EXISTS public.dispute_closure_events (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    dispute_id uuid NOT NULL REFERENCES public.disputes(id) ON DELETE CASCADE,
    closed_by uuid NOT NULL,
    closed_at timestamptz NOT NULL DEFAULT now(),
    closure_summary text NOT NULL,
    payout_released boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now()
);

-- G. dispute_reopening_events (Audit table for reopening actions)
CREATE TABLE IF NOT EXISTS public.dispute_reopening_events (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    dispute_id uuid NOT NULL REFERENCES public.disputes(id) ON DELETE CASCADE,
    reopened_by uuid NOT NULL,
    reopened_at timestamptz NOT NULL DEFAULT now(),
    reopen_reason text NOT NULL,
    investigation_scope text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

-- H. dispute_investigation_findings (Audit table for completed investigations)
CREATE TABLE IF NOT EXISTS public.dispute_investigation_findings (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    dispute_id uuid NOT NULL REFERENCES public.disputes(id) ON DELETE CASCADE,
    reopening_id uuid NOT NULL REFERENCES public.dispute_reopening_events(id) ON DELETE CASCADE,
    investigator_id uuid NOT NULL,
    findings_summary text NOT NULL,
    corrective_action text NOT NULL,
    completed_at timestamptz NOT NULL DEFAULT now(),
    created_at timestamptz NOT NULL DEFAULT now()
);

-- I. dispute_internal_notes (Isolated administrative deliberations)
CREATE TABLE IF NOT EXISTS public.dispute_internal_notes (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    dispute_id uuid NOT NULL REFERENCES public.disputes(id) ON DELETE CASCADE,
    appeal_id uuid REFERENCES public.dispute_appeals(id) ON DELETE SET NULL,
    author_id uuid NOT NULL,
    author_role text NOT NULL CHECK (author_role IN ('admin', 'moderator', 'owner')),
    note_text text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

-- 3. IMMUTABILITY TRIGGERS FOR AUDIT RECORDS
CREATE OR REPLACE FUNCTION public.dispute_prevent_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'Audit records are immutable and cannot be updated or deleted';
END;
$$;

DROP TRIGGER IF EXISTS trg_dispute_initial_decisions_immutable ON public.dispute_initial_decisions;
CREATE TRIGGER trg_dispute_initial_decisions_immutable
    BEFORE UPDATE OR DELETE ON public.dispute_initial_decisions
    FOR EACH ROW EXECUTE FUNCTION public.dispute_prevent_mutation();

DROP TRIGGER IF EXISTS trg_dispute_appeal_decisions_immutable ON public.dispute_appeal_decisions;
CREATE TRIGGER trg_dispute_appeal_decisions_immutable
    BEFORE UPDATE OR DELETE ON public.dispute_appeal_decisions
    FOR EACH ROW EXECUTE FUNCTION public.dispute_prevent_mutation();

DROP TRIGGER IF EXISTS trg_dispute_reviewer_assignments_immutable ON public.dispute_reviewer_assignments;
CREATE TRIGGER trg_dispute_reviewer_assignments_immutable
    BEFORE UPDATE OR DELETE ON public.dispute_reviewer_assignments
    FOR EACH ROW EXECUTE FUNCTION public.dispute_prevent_mutation();

DROP TRIGGER IF EXISTS trg_dispute_appeal_waivers_immutable ON public.dispute_appeal_waivers;
CREATE TRIGGER trg_dispute_appeal_waivers_immutable
    BEFORE UPDATE OR DELETE ON public.dispute_appeal_waivers
    FOR EACH ROW EXECUTE FUNCTION public.dispute_prevent_mutation();

DROP TRIGGER IF EXISTS trg_dispute_closure_events_immutable ON public.dispute_closure_events;
CREATE TRIGGER trg_dispute_closure_events_immutable
    BEFORE UPDATE OR DELETE ON public.dispute_closure_events
    FOR EACH ROW EXECUTE FUNCTION public.dispute_prevent_mutation();

DROP TRIGGER IF EXISTS trg_dispute_reopening_events_immutable ON public.dispute_reopening_events;
CREATE TRIGGER trg_dispute_reopening_events_immutable
    BEFORE UPDATE OR DELETE ON public.dispute_reopening_events
    FOR EACH ROW EXECUTE FUNCTION public.dispute_prevent_mutation();

DROP TRIGGER IF EXISTS trg_dispute_investigation_findings_immutable ON public.dispute_investigation_findings;
CREATE TRIGGER trg_dispute_investigation_findings_immutable
    BEFORE UPDATE OR DELETE ON public.dispute_investigation_findings
    FOR EACH ROW EXECUTE FUNCTION public.dispute_prevent_mutation();

DROP TRIGGER IF EXISTS trg_dispute_internal_notes_immutable ON public.dispute_internal_notes;
CREATE TRIGGER trg_dispute_internal_notes_immutable
    BEFORE UPDATE OR DELETE ON public.dispute_internal_notes
    FOR EACH ROW EXECUTE FUNCTION public.dispute_prevent_mutation();

-- Controlled Appeal Update Trigger: submission details immutable, workflow fields mutable
CREATE OR REPLACE FUNCTION public.dispute_appeal_protect_submission()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'Dispute appeals cannot be deleted';
    END IF;
    IF NEW.id <> OLD.id
       OR NEW.dispute_id <> OLD.dispute_id
       OR NEW.appellant_id <> OLD.appellant_id
       OR NEW.party <> OLD.party
       OR NEW.appeal_level <> OLD.appeal_level
       OR NEW.submission_reason <> OLD.submission_reason
       OR NEW.evidence_urls <> OLD.evidence_urls
       OR NEW.created_at <> OLD.created_at THEN
        RAISE EXCEPTION 'Appeal submission details are immutable';
    END IF;
    NEW.updated_at := now();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_dispute_appeals_protect_submission ON public.dispute_appeals;
CREATE TRIGGER trg_dispute_appeals_protect_submission
    BEFORE UPDATE OR DELETE ON public.dispute_appeals
    FOR EACH ROW EXECUTE FUNCTION public.dispute_appeal_protect_submission();

-- 4. PAYOUT PROTECTION ON orders.payout_held
CREATE OR REPLACE FUNCTION public.orders_protect_payout_release()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    _active_disputes integer;
BEGIN
    IF OLD.payout_held = true AND NEW.payout_held = false THEN
        SELECT count(*) INTO _active_disputes
        FROM public.disputes
        WHERE order_id = NEW.id
          AND (status != 'closed' OR closed_at IS NULL);
        
        IF _active_disputes > 0 THEN
            RAISE EXCEPTION 'Order payout cannot be released while % dispute(s) remain open or unresolved on order %', _active_disputes, NEW.id;
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_orders_payout_held_protection ON public.orders;
CREATE TRIGGER trg_orders_payout_held_protection
    BEFORE UPDATE OF payout_held ON public.orders
    FOR EACH ROW EXECUTE FUNCTION public.orders_protect_payout_release();

-- Ensure dispute creation automatically holds order payout
CREATE OR REPLACE FUNCTION public.disputes_hold_order_payout()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.order_id IS NOT NULL THEN
        UPDATE public.orders SET payout_held = true WHERE id = NEW.order_id;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_disputes_hold_order_payout ON public.disputes;
CREATE TRIGGER trg_disputes_hold_order_payout
    AFTER INSERT ON public.disputes
    FOR EACH ROW EXECUTE FUNCTION public.disputes_hold_order_payout();

-- 5. ROW LEVEL SECURITY POLICIES

ALTER TABLE public.dispute_initial_decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dispute_appeals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dispute_appeal_decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dispute_reviewer_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dispute_appeal_waivers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dispute_closure_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dispute_reopening_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dispute_investigation_findings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dispute_internal_notes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "dispute_initial_decisions_select" ON public.dispute_initial_decisions;
CREATE POLICY "dispute_initial_decisions_select" ON public.dispute_initial_decisions
    FOR SELECT TO authenticated
    USING (
        public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'owner')
        OR EXISTS (
            SELECT 1 FROM public.disputes d
            WHERE d.id = dispute_id AND (d.buyer_id = auth.uid() OR d.seller_id = auth.uid())
        )
    );

DROP POLICY IF EXISTS "dispute_appeals_select" ON public.dispute_appeals;
CREATE POLICY "dispute_appeals_select" ON public.dispute_appeals
    FOR SELECT TO authenticated
    USING (
        public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'owner')
        OR auth.uid() = appellant_id
    );

DROP POLICY IF EXISTS "dispute_appeal_decisions_select" ON public.dispute_appeal_decisions;
CREATE POLICY "dispute_appeal_decisions_select" ON public.dispute_appeal_decisions
    FOR SELECT TO authenticated
    USING (
        public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'owner')
        OR EXISTS (
            SELECT 1 FROM public.disputes d
            WHERE d.id = dispute_id AND (d.buyer_id = auth.uid() OR d.seller_id = auth.uid())
        )
    );

DROP POLICY IF EXISTS "dispute_reviewer_assignments_select" ON public.dispute_reviewer_assignments;
CREATE POLICY "dispute_reviewer_assignments_select" ON public.dispute_reviewer_assignments
    FOR SELECT TO authenticated
    USING (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'owner'));

DROP POLICY IF EXISTS "dispute_appeal_waivers_select" ON public.dispute_appeal_waivers;
CREATE POLICY "dispute_appeal_waivers_select" ON public.dispute_appeal_waivers
    FOR SELECT TO authenticated
    USING (
        public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'owner')
        OR EXISTS (
            SELECT 1 FROM public.disputes d
            WHERE d.id = dispute_id AND (d.buyer_id = auth.uid() OR d.seller_id = auth.uid())
        )
    );

DROP POLICY IF EXISTS "dispute_closure_events_select" ON public.dispute_closure_events;
CREATE POLICY "dispute_closure_events_select" ON public.dispute_closure_events
    FOR SELECT TO authenticated
    USING (
        public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'owner')
        OR EXISTS (
            SELECT 1 FROM public.disputes d
            WHERE d.id = dispute_id AND (d.buyer_id = auth.uid() OR d.seller_id = auth.uid())
        )
    );

DROP POLICY IF EXISTS "dispute_reopening_events_select" ON public.dispute_reopening_events;
CREATE POLICY "dispute_reopening_events_select" ON public.dispute_reopening_events
    FOR SELECT TO authenticated
    USING (
        public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'owner')
        OR EXISTS (
            SELECT 1 FROM public.disputes d
            WHERE d.id = dispute_id AND (d.buyer_id = auth.uid() OR d.seller_id = auth.uid())
        )
    );

DROP POLICY IF EXISTS "dispute_investigation_findings_select" ON public.dispute_investigation_findings;
CREATE POLICY "dispute_investigation_findings_select" ON public.dispute_investigation_findings
    FOR SELECT TO authenticated
    USING (
        public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'owner')
        OR EXISTS (
            SELECT 1 FROM public.disputes d
            WHERE d.id = dispute_id AND (d.buyer_id = auth.uid() OR d.seller_id = auth.uid())
        )
    );

-- dispute_internal_notes: STRICTLY STAFF ONLY. Buyers and sellers cannot read.
DROP POLICY IF EXISTS "dispute_internal_notes_select" ON public.dispute_internal_notes;
CREATE POLICY "dispute_internal_notes_select" ON public.dispute_internal_notes
    FOR SELECT TO authenticated
    USING (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'owner'));

DROP POLICY IF EXISTS "dispute_internal_notes_insert" ON public.dispute_internal_notes;
CREATE POLICY "dispute_internal_notes_insert" ON public.dispute_internal_notes
    FOR INSERT TO authenticated
    WITH CHECK (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'owner'));

-- 6. VIEWS

CREATE OR REPLACE VIEW public.dispute_customer_decisions_view AS
SELECT
    dispute_id,
    'initial' AS stage,
    0 AS appeal_level,
    decision AS outcome,
    public_explanation,
    decided_at
FROM public.dispute_initial_decisions
UNION ALL
SELECT
    dispute_id,
    'appeal' AS stage,
    appeal_level,
    outcome,
    public_explanation,
    decided_at
FROM public.dispute_appeal_decisions;

GRANT SELECT ON public.dispute_customer_decisions_view TO authenticated;

CREATE OR REPLACE VIEW public.dispute_staff_summary_view AS
SELECT
    d.id AS dispute_id,
    d.order_id,
    d.status,
    d.initial_decision,
    d.initial_decision_by,
    d.initial_decision_at,
    d.buyer_appeal_count,
    d.seller_appeal_count,
    d.buyer_appeal_waived,
    d.seller_appeal_waived,
    d.is_reopened,
    d.closed_at,
    d.closed_by,
    (SELECT count(*) FROM public.dispute_appeals a WHERE a.dispute_id = d.id AND a.status != 'decided') AS pending_appeals_count,
    (SELECT count(*) FROM public.dispute_internal_notes n WHERE n.dispute_id = d.id) AS internal_notes_count
FROM public.disputes d;

GRANT SELECT ON public.dispute_staff_summary_view TO authenticated;

-- 7. WORKFLOW FUNCTIONS WITH STANDARDIZED PARENT-FIRST LOCKING

-- FUNCTION 1: record_initial_dispute_decision
CREATE OR REPLACE FUNCTION public.record_initial_dispute_decision(
    _dispute_id uuid,
    _decision text,
    _public_explanation text,
    _internal_note text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_dispute public.disputes%ROWTYPE;
    v_decision_id uuid;
BEGIN
    IF v_caller IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;
    IF NOT (public.has_role(v_caller, 'admin') OR public.has_role(v_caller, 'owner')) THEN
        RAISE EXCEPTION 'Permission denied: Administrator or owner role required';
    END IF;
    IF _decision NOT IN ('buyer_favored', 'seller_favored', 'split', 'dismissed', 'no_fault_refund') THEN
        RAISE EXCEPTION 'Invalid initial decision value';
    END IF;

    -- Standard Lock Order: 1 & 2. Parent dispute row lock
    SELECT * INTO v_dispute
    FROM public.disputes
    WHERE id = _dispute_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Dispute % not found', _dispute_id;
    END IF;
    IF v_dispute.initial_decision IS NOT NULL THEN
        RAISE EXCEPTION 'Initial decision has already been recorded for dispute %', _dispute_id;
    END IF;

    -- Insert audit record
    INSERT INTO public.dispute_initial_decisions (
        dispute_id, decision, decided_by, decided_at, public_explanation
    ) VALUES (
        _dispute_id, _decision, v_caller, now(), _public_explanation
    ) RETURNING id INTO v_decision_id;

    -- Update parent dispute
    UPDATE public.disputes
    SET initial_decision = _decision,
        initial_decision_by = v_caller,
        initial_decision_at = now(),
        initial_decision_note = _public_explanation,
        status = 'initially_decided',
        updated_at = now()
    WHERE id = _dispute_id;

    -- Record optional internal note
    IF _internal_note IS NOT NULL AND length(trim(_internal_note)) > 0 THEN
        INSERT INTO public.dispute_internal_notes (
            dispute_id, author_id, author_role, note_text
        ) VALUES (
            _dispute_id, v_caller,
            CASE WHEN public.has_role(v_caller, 'owner') THEN 'owner' ELSE 'admin' END,
            _internal_note
        );
    END IF;

    -- Ensure order payout remains held
    IF v_dispute.order_id IS NOT NULL THEN
        UPDATE public.orders SET payout_held = true WHERE id = v_dispute.order_id;
    END IF;

    RETURN v_decision_id;
END;
$$;

-- FUNCTION 2: submit_dispute_appeal
CREATE OR REPLACE FUNCTION public.submit_dispute_appeal(
    _dispute_id uuid,
    _submission_reason text,
    _evidence_urls text[] DEFAULT '{}'
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_dispute public.disputes%ROWTYPE;
    v_party text;
    v_current_count integer;
    v_next_level integer;
    v_appeal_id uuid;
    v_pending_prior integer;
BEGIN
    IF v_caller IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    -- Standard Lock Order: 1 & 2. Parent dispute row lock
    SELECT * INTO v_dispute
    FROM public.disputes
    WHERE id = _dispute_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Dispute % not found', _dispute_id;
    END IF;

    -- Determine party authoritatively
    IF v_caller = v_dispute.buyer_id THEN
        v_party := 'buyer';
        v_current_count := v_dispute.buyer_appeal_count;
        IF v_dispute.buyer_appeal_waived THEN
            RAISE EXCEPTION 'Buyer has waived remaining appeal rights';
        END IF;
    ELSIF v_caller = v_dispute.seller_id THEN
        v_party := 'seller';
        v_current_count := v_dispute.seller_appeal_count;
        IF v_dispute.seller_appeal_waived THEN
            RAISE EXCEPTION 'Seller has waived remaining appeal rights';
        END IF;
    ELSE
        RAISE EXCEPTION 'Caller is neither buyer nor seller on this dispute';
    END IF;

    IF v_dispute.initial_decision IS NULL THEN
        RAISE EXCEPTION 'Appeals cannot be filed before an initial decision is recorded';
    END IF;

    IF v_dispute.closed_at IS NOT NULL AND NOT v_dispute.is_reopened THEN
        RAISE EXCEPTION 'Dispute is closed and cannot accept appeals unless reopened';
    END IF;

    IF v_current_count >= 3 THEN
        RAISE EXCEPTION 'Maximum appeals reached (3) for %', v_party;
    END IF;

    -- Check if prior appeal from this party is undecided
    SELECT count(*) INTO v_pending_prior
    FROM public.dispute_appeals
    WHERE dispute_id = _dispute_id
      AND party = v_party
      AND status != 'decided';

    IF v_pending_prior > 0 THEN
        RAISE EXCEPTION 'Previous appeal from % is still under review', v_party;
    END IF;

    v_next_level := v_current_count + 1;

    -- Insert appeal
    INSERT INTO public.dispute_appeals (
        dispute_id, appellant_id, party, appeal_level, submission_reason, evidence_urls, status
    ) VALUES (
        _dispute_id, v_caller, v_party, v_next_level, _submission_reason, _evidence_urls, 'submitted'
    ) RETURNING id INTO v_appeal_id;

    -- Update parent dispute appeal count
    IF v_party = 'buyer' THEN
        UPDATE public.disputes
        SET buyer_appeal_count = v_next_level, status = 'under_appeal', updated_at = now()
        WHERE id = _dispute_id;
    ELSE
        UPDATE public.disputes
        SET seller_appeal_count = v_next_level, status = 'under_appeal', updated_at = now()
        WHERE id = _dispute_id;
    END IF;

    -- Re-affirm payout hold
    IF v_dispute.order_id IS NOT NULL THEN
        UPDATE public.orders SET payout_held = true WHERE id = v_dispute.order_id;
    END IF;

    RETURN v_appeal_id;
END;
$$;

-- FUNCTION 3: submit_appeal_waiver
CREATE OR REPLACE FUNCTION public.submit_appeal_waiver(
    _dispute_id uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_dispute public.disputes%ROWTYPE;
    v_party text;
    v_remaining integer;
    v_waiver_id uuid;
BEGIN
    IF v_caller IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    -- Standard Lock Order: 1 & 2. Parent dispute row lock
    SELECT * INTO v_dispute
    FROM public.disputes
    WHERE id = _dispute_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Dispute % not found', _dispute_id;
    END IF;

    IF v_caller = v_dispute.buyer_id THEN
        v_party := 'buyer';
        IF v_dispute.buyer_appeal_waived THEN
            RAISE EXCEPTION 'Buyer has already waived appeal rights';
        END IF;
        v_remaining := 3 - v_dispute.buyer_appeal_count;
        UPDATE public.disputes
        SET buyer_appeal_waived = true, buyer_appeal_waived_at = now(), updated_at = now()
        WHERE id = _dispute_id;
    ELSIF v_caller = v_dispute.seller_id THEN
        v_party := 'seller';
        IF v_dispute.seller_appeal_waived THEN
            RAISE EXCEPTION 'Seller has already waived appeal rights';
        END IF;
        v_remaining := 3 - v_dispute.seller_appeal_count;
        UPDATE public.disputes
        SET seller_appeal_waived = true, seller_appeal_waived_at = now(), updated_at = now()
        WHERE id = _dispute_id;
    ELSE
        RAISE EXCEPTION 'Caller is neither buyer nor seller on this dispute';
    END IF;

    INSERT INTO public.dispute_appeal_waivers (
        dispute_id, waived_by, party, remaining_appeals_forfeited
    ) VALUES (
        _dispute_id, v_caller, v_party, GREATEST(0, v_remaining)
    ) RETURNING id INTO v_waiver_id;

    RETURN v_waiver_id;
END;
$$;

-- FUNCTION 4: assign_appeal_reviewer
CREATE OR REPLACE FUNCTION public.assign_appeal_reviewer(
    _appeal_id uuid,
    _reviewer_id uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_appeal public.dispute_appeals%ROWTYPE;
    v_dispute public.disputes%ROWTYPE;
    v_parent_id uuid;
    v_is_owner boolean;
    v_is_admin boolean;
    v_is_moderator boolean;
    v_prior_decision_count integer;
    v_assignment_id uuid;
    v_action text := 'assigned';
BEGIN
    IF v_caller IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;
    IF NOT (public.has_role(v_caller, 'admin') OR public.has_role(v_caller, 'owner')) THEN
        RAISE EXCEPTION 'Permission denied: Administrator or owner role required to assign reviewers';
    END IF;

    -- Standard Lock Order: 1. Lookup parent dispute ID
    SELECT dispute_id INTO v_parent_id
    FROM public.dispute_appeals
    WHERE id = _appeal_id;

    IF v_parent_id IS NULL THEN
        RAISE EXCEPTION 'Appeal % not found', _appeal_id;
    END IF;

    -- Standard Lock Order: 2. Lock parent dispute row
    SELECT * INTO v_dispute
    FROM public.disputes
    WHERE id = v_parent_id
    FOR UPDATE;

    -- Standard Lock Order: 3. Reload and lock appeal row
    SELECT * INTO v_appeal
    FROM public.dispute_appeals
    WHERE id = _appeal_id
    FOR UPDATE;

    IF v_appeal.status = 'decided' THEN
        RAISE EXCEPTION 'Cannot assign reviewer to an already decided appeal';
    END IF;

    -- Reviewer Independence Checks:
    IF _reviewer_id = v_dispute.buyer_id OR _reviewer_id = v_dispute.seller_id THEN
        RAISE EXCEPTION 'Reviewer independence violation: Reviewer cannot be a party to the dispute';
    END IF;

    IF _reviewer_id = v_dispute.initial_decision_by THEN
        RAISE EXCEPTION 'Reviewer independence violation: Reviewer decided the initial dispute';
    END IF;

    SELECT count(*) INTO v_prior_decision_count
    FROM public.dispute_appeal_decisions
    WHERE dispute_id = v_parent_id AND reviewer_id = _reviewer_id;

    IF v_prior_decision_count > 0 THEN
        RAISE EXCEPTION 'Reviewer independence violation: Reviewer previously decided an appeal on this dispute';
    END IF;

    -- Role requirements based on appeal level:
    v_is_owner := public.has_role(_reviewer_id, 'owner');
    v_is_admin := public.has_role(_reviewer_id, 'admin');
    v_is_moderator := public.has_role(_reviewer_id, 'moderator');

    IF v_appeal.appeal_level = 3 THEN
        IF NOT v_is_owner THEN
            RAISE EXCEPTION 'Appeal Level 3 requires platform owner as reviewer';
        END IF;
    ELSE
        IF NOT (v_is_admin OR v_is_moderator OR v_is_owner) THEN
            RAISE EXCEPTION 'Reviewer must have moderator, admin, or owner role';
        END IF;
    END IF;

    IF v_appeal.assigned_reviewer_id IS NOT NULL THEN
        v_action := 'reassigned';
    END IF;

    INSERT INTO public.dispute_reviewer_assignments (
        appeal_id, dispute_id, reviewer_id, assigned_by, assignment_level, action
    ) VALUES (
        _appeal_id, v_parent_id, _reviewer_id, v_caller, v_appeal.appeal_level, v_action
    ) RETURNING id INTO v_assignment_id;

    UPDATE public.dispute_appeals
    SET assigned_reviewer_id = _reviewer_id,
        assigned_at = now(),
        status = 'assigned',
        updated_at = now()
    WHERE id = _appeal_id;

    RETURN v_assignment_id;
END;
$$;

-- FUNCTION 5: record_appeal_decision (Enforces owner assignment for Level 3, strips internal notes)
CREATE OR REPLACE FUNCTION public.record_appeal_decision(
    _appeal_id uuid,
    _outcome text,
    _public_explanation text,
    _internal_note text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_appeal public.dispute_appeals%ROWTYPE;
    v_dispute public.disputes%ROWTYPE;
    v_parent_id uuid;
    v_decision_id uuid;
    v_reviewer_role text;
    v_prior_decision_count integer;
BEGIN
    IF v_caller IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;
    IF _outcome NOT IN ('upheld', 'overturned', 'modified', 'remanded') THEN
        RAISE EXCEPTION 'Invalid appeal outcome';
    END IF;

    -- Standard Lock Order: 1. Lookup parent dispute ID
    SELECT dispute_id INTO v_parent_id
    FROM public.dispute_appeals
    WHERE id = _appeal_id;

    IF v_parent_id IS NULL THEN
        RAISE EXCEPTION 'Appeal % not found', _appeal_id;
    END IF;

    -- Standard Lock Order: 2. Lock parent dispute row
    SELECT * INTO v_dispute
    FROM public.disputes
    WHERE id = v_parent_id
    FOR UPDATE;

    -- Standard Lock Order: 3. Reload and lock appeal row
    SELECT * INTO v_appeal
    FROM public.dispute_appeals
    WHERE id = _appeal_id
    FOR UPDATE;

    IF v_appeal.status = 'decided' THEN
        RAISE EXCEPTION 'Appeal % has already been decided', _appeal_id;
    END IF;

    -- Requirement 2: Assigned reviewer MUST match auth.uid() at EVERY level including Appeal 3
    IF v_appeal.assigned_reviewer_id IS NULL OR v_appeal.assigned_reviewer_id <> v_caller THEN
        RAISE EXCEPTION 'Permission denied: Caller % is not the assigned reviewer for this appeal', v_caller;
    END IF;

    -- Role validation
    IF v_appeal.appeal_level = 3 THEN
        IF NOT public.has_role(v_caller, 'owner') THEN
            RAISE EXCEPTION 'Appeal Level 3 decision requires platform owner';
        END IF;
        v_reviewer_role := 'owner';
    ELSE
        IF public.has_role(v_caller, 'owner') THEN
            v_reviewer_role := 'owner';
        ELSIF public.has_role(v_caller, 'admin') THEN
            v_reviewer_role := 'admin';
        ELSIF public.has_role(v_caller, 'moderator') THEN
            v_reviewer_role := 'moderator';
        ELSE
            RAISE EXCEPTION 'Reviewer must have moderator, admin, or owner role';
        END IF;
    END IF;

    -- Independence validation
    IF v_caller = v_dispute.buyer_id OR v_caller = v_dispute.seller_id THEN
        RAISE EXCEPTION 'Reviewer independence violation: Reviewer cannot be a party to the dispute';
    END IF;
    IF v_caller = v_dispute.initial_decision_by THEN
        RAISE EXCEPTION 'Reviewer independence violation: Reviewer decided the initial dispute';
    END IF;
    SELECT count(*) INTO v_prior_decision_count
    FROM public.dispute_appeal_decisions
    WHERE dispute_id = v_parent_id AND reviewer_id = v_caller;
    IF v_prior_decision_count > 0 THEN
        RAISE EXCEPTION 'Reviewer independence violation: Reviewer previously decided an appeal on this dispute';
    END IF;

    -- Requirement 3: Store decision WITHOUT internal_notes
    INSERT INTO public.dispute_appeal_decisions (
        appeal_id, dispute_id, reviewer_id, reviewer_role, appeal_level, outcome, public_explanation
    ) VALUES (
        _appeal_id, v_parent_id, v_caller, v_reviewer_role, v_appeal.appeal_level, _outcome, _public_explanation
    ) RETURNING id INTO v_decision_id;

    UPDATE public.dispute_appeals
    SET status = 'decided',
        decision_id = v_decision_id,
        updated_at = now()
    WHERE id = _appeal_id;

    -- Internal notes recorded exclusively in dispute_internal_notes
    IF _internal_note IS NOT NULL AND length(trim(_internal_note)) > 0 THEN
        INSERT INTO public.dispute_internal_notes (
            dispute_id, appeal_id, author_id, author_role, note_text
        ) VALUES (
            v_parent_id, _appeal_id, v_caller, v_reviewer_role, _internal_note
        );
    END IF;

    RETURN v_decision_id;
END;
$$;

-- FUNCTION 6: reopen_dispute
CREATE OR REPLACE FUNCTION public.reopen_dispute(
    _dispute_id uuid,
    _reopen_reason text,
    _investigation_scope text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_dispute public.disputes%ROWTYPE;
    v_reopen_id uuid;
BEGIN
    IF v_caller IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;
    IF NOT (public.has_role(v_caller, 'admin') OR public.has_role(v_caller, 'owner')) THEN
        RAISE EXCEPTION 'Permission denied: Administrator or owner role required to reopen disputes';
    END IF;

    -- Standard Lock Order: 1 & 2. Parent dispute row lock
    SELECT * INTO v_dispute
    FROM public.disputes
    WHERE id = _dispute_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Dispute % not found', _dispute_id;
    END IF;

    IF v_dispute.closed_at IS NULL AND v_dispute.status != 'closed' THEN
        RAISE EXCEPTION 'Dispute % is currently open and cannot be reopened', _dispute_id;
    END IF;

    -- Insert reopening audit event
    INSERT INTO public.dispute_reopening_events (
        dispute_id, reopened_by, reopen_reason, investigation_scope
    ) VALUES (
        _dispute_id, v_caller, _reopen_reason, _investigation_scope
    ) RETURNING id INTO v_reopen_id;

    -- Clear closure timestamps and mark reopened
    UPDATE public.disputes
    SET is_reopened = true,
        status = 'reopened',
        active_investigation_id = v_reopen_id,
        closed_at = NULL,
        closed_by = NULL,
        closure_event_id = NULL,
        updated_at = now()
    WHERE id = _dispute_id;

    -- Immediately re-lock order payout
    IF v_dispute.order_id IS NOT NULL THEN
        UPDATE public.orders SET payout_held = true WHERE id = v_dispute.order_id;
    END IF;

    RETURN v_reopen_id;
END;
$$;

-- FUNCTION 7: complete_reopened_investigation
CREATE OR REPLACE FUNCTION public.complete_reopened_investigation(
    _dispute_id uuid,
    _findings_summary text,
    _corrective_action text,
    _internal_note text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_dispute public.disputes%ROWTYPE;
    v_finding_id uuid;
BEGIN
    IF v_caller IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;
    IF NOT (public.has_role(v_caller, 'admin') OR public.has_role(v_caller, 'owner')) THEN
        RAISE EXCEPTION 'Permission denied: Administrator or owner role required';
    END IF;

    -- Standard Lock Order: 1 & 2. Parent dispute row lock
    SELECT * INTO v_dispute
    FROM public.disputes
    WHERE id = _dispute_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Dispute % not found', _dispute_id;
    END IF;

    IF NOT v_dispute.is_reopened OR v_dispute.active_investigation_id IS NULL THEN
        RAISE EXCEPTION 'Dispute % has no active investigation to complete', _dispute_id;
    END IF;

    INSERT INTO public.dispute_investigation_findings (
        dispute_id, reopening_id, investigator_id, findings_summary, corrective_action
    ) VALUES (
        _dispute_id, v_dispute.active_investigation_id, v_caller, _findings_summary, _corrective_action
    ) RETURNING id INTO v_finding_id;

    UPDATE public.disputes
    SET is_reopened = false,
        active_investigation_id = NULL,
        status = 'investigation_completed',
        updated_at = now()
    WHERE id = _dispute_id;

    IF _internal_note IS NOT NULL AND length(trim(_internal_note)) > 0 THEN
        INSERT INTO public.dispute_internal_notes (
            dispute_id, author_id, author_role, note_text
        ) VALUES (
            _dispute_id, v_caller,
            CASE WHEN public.has_role(v_caller, 'owner') THEN 'owner' ELSE 'admin' END,
            _internal_note
        );
    END IF;

    RETURN v_finding_id;
END;
$$;

-- FUNCTION 8: close_dispute_and_reconcile_payout (Formal closure & payout verification)
CREATE OR REPLACE FUNCTION public.close_dispute_and_reconcile_payout(
    _dispute_id uuid,
    _closure_summary text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_dispute public.disputes%ROWTYPE;
    v_pending_appeals integer;
    v_other_open_disputes integer;
    v_closure_id uuid;
    v_release_payout boolean := false;
BEGIN
    IF v_caller IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;
    IF NOT (public.has_role(v_caller, 'admin') OR public.has_role(v_caller, 'owner')) THEN
        RAISE EXCEPTION 'Permission denied: Administrator or owner role required to close disputes';
    END IF;

    -- Standard Lock Order: 1 & 2. Parent dispute row lock
    SELECT * INTO v_dispute
    FROM public.disputes
    WHERE id = _dispute_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Dispute % not found', _dispute_id;
    END IF;

    -- Requirement 5 Condition 1: Initial decision exists
    IF v_dispute.initial_decision IS NULL THEN
        RAISE EXCEPTION 'Dispute cannot be closed without an initial decision';
    END IF;

    -- Requirement 5 Condition 2: Both parties independently exhausted (count=3) or waived
    IF NOT (v_dispute.buyer_appeal_waived OR v_dispute.buyer_appeal_count = 3) THEN
        RAISE EXCEPTION 'Dispute cannot be closed: Buyer has neither exhausted 3 appeals nor waived remaining rights';
    END IF;
    IF NOT (v_dispute.seller_appeal_waived OR v_dispute.seller_appeal_count = 3) THEN
        RAISE EXCEPTION 'Dispute cannot be closed: Seller has neither exhausted 3 appeals nor waived remaining rights';
    END IF;

    -- Requirement 5 Condition 3: All submitted appeals are decided
    SELECT count(*) INTO v_pending_appeals
    FROM public.dispute_appeals
    WHERE dispute_id = _dispute_id AND status != 'decided';

    IF v_pending_appeals > 0 THEN
        RAISE EXCEPTION 'Dispute cannot be closed: % appeal(s) remain undecided', v_pending_appeals;
    END IF;

    -- Requirement 5 Condition 4: No active reopened investigation
    IF v_dispute.is_reopened OR v_dispute.active_investigation_id IS NOT NULL THEN
        RAISE EXCEPTION 'Dispute cannot be closed while an active investigation is ongoing';
    END IF;

    -- Requirement 5 Condition 5: Multi-dispute order check
    IF v_dispute.order_id IS NOT NULL THEN
        SELECT count(*) INTO v_other_open_disputes
        FROM public.disputes
        WHERE order_id = v_dispute.order_id
          AND id <> _dispute_id
          AND (status != 'closed' OR closed_at IS NULL);
        
        IF v_other_open_disputes = 0 THEN
            v_release_payout := true;
        END IF;
    END IF;

    -- Insert closure audit event
    INSERT INTO public.dispute_closure_events (
        dispute_id, closed_by, closure_summary, payout_released
    ) VALUES (
        _dispute_id, v_caller, _closure_summary, v_release_payout
    ) RETURNING id INTO v_closure_id;

    -- Update dispute status
    UPDATE public.disputes
    SET closed_at = now(),
        closed_by = v_caller,
        closure_event_id = v_closure_id,
        status = 'closed',
        updated_at = now()
    WHERE id = _dispute_id;

    -- Release order payout only if no other active disputes exist on this order
    IF v_release_payout AND v_dispute.order_id IS NOT NULL THEN
        UPDATE public.orders SET payout_held = false WHERE id = v_dispute.order_id;
    END IF;

    RETURN v_closure_id;
END;
$$;

-- 8. EXPLICIT PERMISSIONS & GRANTS
REVOKE EXECUTE ON FUNCTION public.record_initial_dispute_decision FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.submit_dispute_appeal FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.submit_appeal_waiver FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.assign_appeal_reviewer FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.record_appeal_decision FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.reopen_dispute FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.complete_reopened_investigation FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.close_dispute_and_reconcile_payout FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.record_initial_dispute_decision TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_dispute_appeal TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_appeal_waiver TO authenticated;
GRANT EXECUTE ON FUNCTION public.assign_appeal_reviewer TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_appeal_decision TO authenticated;
GRANT EXECUTE ON FUNCTION public.reopen_dispute TO authenticated;
GRANT EXECUTE ON FUNCTION public.complete_reopened_investigation TO authenticated;
GRANT EXECUTE ON FUNCTION public.close_dispute_and_reconcile_payout TO authenticated;

-- ===== Part B: V7 upgrade (verbatim minus top-level BEGIN;/COMMIT;) =====
-- ============================================================================
-- Migration: 0066_dispute_v7_upgrade_and_security.sql
-- Description: Phase 2 V7 Authoritative Dispute Architecture Upgrade
-- Safe for fresh databases, legacy databases, and databases with V5 draft tables.
-- ============================================================================


-- ----------------------------------------------------------------------------
-- 1. Prerequisites: Verify app_role enum
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'app_role') THEN
    CREATE TYPE public.app_role AS ENUM ('buyer', 'seller', 'moderator', 'admin', 'owner');
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 2. Drop Legacy V5 Immutable Triggers Safely (Check Table Existence First)
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'dispute_initial_decisions') THEN
    DROP TRIGGER IF EXISTS trg_dispute_initial_decisions_immutable ON public.dispute_initial_decisions;
    DROP TRIGGER IF EXISTS trg_initial_decisions_append_only ON public.dispute_initial_decisions;
    DROP TRIGGER IF EXISTS trg_dispute_prevent_mutation ON public.dispute_initial_decisions;
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'dispute_appeals') THEN
    DROP TRIGGER IF EXISTS trg_dispute_appeals_protect_submission ON public.dispute_appeals;
    DROP TRIGGER IF EXISTS trg_appeals_protect_submission ON public.dispute_appeals;
    DROP TRIGGER IF EXISTS trg_appeals_delete_block ON public.dispute_appeals;
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'dispute_appeal_decisions') THEN
    DROP TRIGGER IF EXISTS trg_dispute_appeal_decisions_immutable ON public.dispute_appeal_decisions;
    DROP TRIGGER IF EXISTS trg_appeal_decisions_append_only ON public.dispute_appeal_decisions;
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'dispute_reviewer_assignments') THEN
    DROP TRIGGER IF EXISTS trg_dispute_reviewer_assignments_immutable ON public.dispute_reviewer_assignments;
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'dispute_appeal_assignments') THEN
    DROP TRIGGER IF EXISTS trg_appeal_assignments_append_only ON public.dispute_appeal_assignments;
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'dispute_appeal_waivers') THEN
    DROP TRIGGER IF EXISTS trg_dispute_appeal_waivers_immutable ON public.dispute_appeal_waivers;
    DROP TRIGGER IF EXISTS trg_appeal_waivers_append_only ON public.dispute_appeal_waivers;
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'dispute_closure_events') THEN
    DROP TRIGGER IF EXISTS trg_dispute_closure_events_immutable ON public.dispute_closure_events;
    DROP TRIGGER IF EXISTS trg_closure_events_append_only ON public.dispute_closure_events;
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'dispute_formal_closures') THEN
    DROP TRIGGER IF EXISTS trg_dispute_closures_immutable ON public.dispute_formal_closures;
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'dispute_reopening_events') THEN
    DROP TRIGGER IF EXISTS trg_dispute_reopening_events_immutable ON public.dispute_reopening_events;
    DROP TRIGGER IF EXISTS trg_reopening_events_append_only ON public.dispute_reopening_events;
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'dispute_investigation_findings') THEN
    DROP TRIGGER IF EXISTS trg_dispute_investigation_findings_immutable ON public.dispute_investigation_findings;
    DROP TRIGGER IF EXISTS trg_investigation_findings_append_only ON public.dispute_investigation_findings;
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'dispute_internal_notes') THEN
    DROP TRIGGER IF EXISTS trg_dispute_internal_notes_immutable ON public.dispute_internal_notes;
    DROP TRIGGER IF EXISTS trg_internal_notes_append_only ON public.dispute_internal_notes;
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 3. Upgrade public.disputes Table (Integrity & Workflow Fields)
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  -- Add participant identity fields
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'disputes' AND column_name = 'buyer_id') THEN
    ALTER TABLE public.disputes ADD COLUMN buyer_id uuid REFERENCES public.profiles(id);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'disputes' AND column_name = 'seller_id') THEN
    ALTER TABLE public.disputes ADD COLUMN seller_id uuid REFERENCES public.profiles(id);
  END IF;

  -- Add / Reconcile appeal counters
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'disputes' AND column_name = 'buyer_appeals_count') THEN
    ALTER TABLE public.disputes RENAME COLUMN buyer_appeals_count TO buyer_appeal_count;
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'disputes' AND column_name = 'buyer_appeal_count') THEN
    ALTER TABLE public.disputes ADD COLUMN buyer_appeal_count integer NOT NULL DEFAULT 0;
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'disputes' AND column_name = 'seller_appeals_count') THEN
    ALTER TABLE public.disputes RENAME COLUMN seller_appeals_count TO seller_appeal_count;
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'disputes' AND column_name = 'seller_appeal_count') THEN
    ALTER TABLE public.disputes ADD COLUMN seller_appeal_count integer NOT NULL DEFAULT 0;
  END IF;

  -- Add waiver flags
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'disputes' AND column_name = 'buyer_appeals_waived') THEN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'disputes' AND column_name = 'buyer_appeal_waived') THEN
      ALTER TABLE public.disputes ADD COLUMN buyer_appeals_waived boolean NOT NULL DEFAULT false;
      UPDATE public.disputes SET buyer_appeals_waived = buyer_appeal_waived;
    ELSE
      ALTER TABLE public.disputes ADD COLUMN buyer_appeals_waived boolean NOT NULL DEFAULT false;
    END IF;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'disputes' AND column_name = 'seller_appeals_waived') THEN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'disputes' AND column_name = 'seller_appeal_waived') THEN
      ALTER TABLE public.disputes ADD COLUMN seller_appeals_waived boolean NOT NULL DEFAULT false;
      UPDATE public.disputes SET seller_appeals_waived = seller_appeal_waived;
    ELSE
      ALTER TABLE public.disputes ADD COLUMN seller_appeals_waived boolean NOT NULL DEFAULT false;
    END IF;
  END IF;

  -- Add investigation and closure tracking columns
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'disputes' AND column_name = 'initial_decision_recorded') THEN
    ALTER TABLE public.disputes ADD COLUMN initial_decision_recorded boolean NOT NULL DEFAULT false;
    UPDATE public.disputes SET initial_decision_recorded = true WHERE initial_decision IS NOT NULL;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'disputes' AND column_name = 'is_reopened') THEN
    ALTER TABLE public.disputes ADD COLUMN is_reopened boolean NOT NULL DEFAULT false;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'disputes' AND column_name = 'investigation_active') THEN
    ALTER TABLE public.disputes ADD COLUMN investigation_active boolean NOT NULL DEFAULT false;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'disputes' AND column_name = 'current_reopen_event_id') THEN
    ALTER TABLE public.disputes ADD COLUMN current_reopen_event_id uuid;
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'disputes' AND column_name = 'active_investigation_id') THEN
      UPDATE public.disputes SET current_reopen_event_id = active_investigation_id WHERE active_investigation_id IS NOT NULL;
    END IF;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'disputes' AND column_name = 'investigation_completed_at') THEN
    ALTER TABLE public.disputes ADD COLUMN investigation_completed_at timestamptz;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'disputes' AND column_name = 'closure_event_id') THEN
    ALTER TABLE public.disputes ADD COLUMN closure_event_id uuid;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'disputes' AND column_name = 'closed_at') THEN
    ALTER TABLE public.disputes ADD COLUMN closed_at timestamptz;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'disputes' AND column_name = 'payout_held') THEN
    ALTER TABLE public.disputes ADD COLUMN payout_held boolean NOT NULL DEFAULT true;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'disputes' AND column_name = 'requires_manual_reconciliation') THEN
    ALTER TABLE public.disputes ADD COLUMN requires_manual_reconciliation boolean NOT NULL DEFAULT false;
  END IF;
END $$;

-- Backfill participants from linked orders where possible
UPDATE public.disputes d
SET 
  buyer_id = o.buyer_id,
  seller_id = o.seller_id
FROM public.orders o
WHERE d.order_id = o.id
  AND (d.buyer_id IS NULL OR d.seller_id IS NULL);

-- Flag historical disputes that lack linked orders for manual staff review
UPDATE public.disputes
SET requires_manual_reconciliation = true
WHERE (buyer_id IS NULL OR seller_id IS NULL)
  AND requires_manual_reconciliation = false;

-- ----------------------------------------------------------------------------
-- 4. Upgrade / Create Audit Tables (Actual V5 Column Mappings & Reconciliation)
-- ----------------------------------------------------------------------------

-- A. dispute_initial_decisions
CREATE TABLE IF NOT EXISTS public.dispute_initial_decisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dispute_id uuid NOT NULL REFERENCES public.disputes(id) ON DELETE RESTRICT,
  decided_by uuid NOT NULL REFERENCES public.profiles(id),
  decided_by_role public.app_role NOT NULL,
  outcome text NOT NULL,
  summary text NOT NULL,
  awarded_amount_cents integer NOT NULL DEFAULT 0,
  requires_return boolean NOT NULL DEFAULT false,
  decided_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

DO $$
BEGIN
  -- Migrate V5 outcome from decision
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_initial_decisions' AND column_name = 'outcome') THEN
    ALTER TABLE public.dispute_initial_decisions ADD COLUMN outcome text;
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_initial_decisions' AND column_name = 'decision') THEN
      UPDATE public.dispute_initial_decisions SET outcome = decision;
    END IF;
    UPDATE public.dispute_initial_decisions SET outcome = 'investigation_closed' WHERE outcome IS NULL;
    ALTER TABLE public.dispute_initial_decisions ALTER COLUMN outcome SET NOT NULL;
  END IF;

  -- Migrate V5 summary from public_explanation
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_initial_decisions' AND column_name = 'summary') THEN
    ALTER TABLE public.dispute_initial_decisions ADD COLUMN summary text;
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_initial_decisions' AND column_name = 'public_explanation') THEN
      UPDATE public.dispute_initial_decisions SET summary = public_explanation;
    END IF;
    UPDATE public.dispute_initial_decisions SET summary = 'Historical initial decision recorded' WHERE summary IS NULL;
    ALTER TABLE public.dispute_initial_decisions ALTER COLUMN summary SET NOT NULL;
  END IF;

  -- Derive decided_by_role from profiles / user_roles if missing
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_initial_decisions' AND column_name = 'decided_by_role') THEN
    ALTER TABLE public.dispute_initial_decisions ADD COLUMN decided_by_role public.app_role;
    UPDATE public.dispute_initial_decisions
    SET decided_by_role = CASE
      WHEN public.has_role(decided_by, 'owner') THEN 'owner'::public.app_role
      ELSE 'admin'::public.app_role
    END;
    ALTER TABLE public.dispute_initial_decisions ALTER COLUMN decided_by_role SET NOT NULL;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_initial_decisions' AND column_name = 'awarded_amount_cents') THEN
    ALTER TABLE public.dispute_initial_decisions ADD COLUMN awarded_amount_cents integer NOT NULL DEFAULT 0;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_initial_decisions' AND column_name = 'requires_return') THEN
    ALTER TABLE public.dispute_initial_decisions ADD COLUMN requires_return boolean NOT NULL DEFAULT false;
  END IF;

  -- Relax legacy constraints for backward compatibility
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_initial_decisions' AND column_name = 'decision') THEN
    ALTER TABLE public.dispute_initial_decisions ALTER COLUMN decision DROP NOT NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_initial_decisions' AND column_name = 'public_explanation') THEN
    ALTER TABLE public.dispute_initial_decisions ALTER COLUMN public_explanation DROP NOT NULL;
  END IF;
  ALTER TABLE public.dispute_initial_decisions DROP CONSTRAINT IF EXISTS dispute_initial_decisions_decision_check;
END $$;

-- B. dispute_appeals
CREATE TABLE IF NOT EXISTS public.dispute_appeals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dispute_id uuid NOT NULL REFERENCES public.disputes(id) ON DELETE RESTRICT,
  appellant_id uuid NOT NULL REFERENCES public.profiles(id),
  appellant_party text NOT NULL CHECK (appellant_party IN ('buyer', 'seller')),
  appeal_level integer NOT NULL CHECK (appeal_level BETWEEN 1 AND 3),
  party_appeal_number integer NOT NULL CHECK (party_appeal_number BETWEEN 1 AND 3),
  reason text NOT NULL,
  evidence_keys text[] NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'assigned', 'under_review', 'decided', 'dismissed')),
  assigned_reviewer_id uuid REFERENCES public.profiles(id),
  assigned_reviewer_role public.app_role,
  assigned_at timestamptz,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

DO $$
BEGIN
  -- Map V5 party -> appellant_party
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_appeals' AND column_name = 'party') THEN
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_appeals' AND column_name = 'appellant_party') THEN
      ALTER TABLE public.dispute_appeals ADD COLUMN appellant_party text;
      UPDATE public.dispute_appeals SET appellant_party = party WHERE appellant_party IS NULL;
      ALTER TABLE public.dispute_appeals ALTER COLUMN appellant_party SET NOT NULL;
    END IF;
  END IF;

  -- Map V5 appeal_level -> party_appeal_number
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_appeals' AND column_name = 'party_appeal_number') THEN
    ALTER TABLE public.dispute_appeals ADD COLUMN party_appeal_number integer;
    UPDATE public.dispute_appeals SET party_appeal_number = COALESCE(appeal_level, 1) WHERE party_appeal_number IS NULL;
    ALTER TABLE public.dispute_appeals ALTER COLUMN party_appeal_number SET NOT NULL;
  END IF;

  -- Map V5 submission_reason -> reason
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_appeals' AND column_name = 'submission_reason') THEN
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_appeals' AND column_name = 'reason') THEN
      ALTER TABLE public.dispute_appeals ADD COLUMN reason text;
      UPDATE public.dispute_appeals SET reason = submission_reason WHERE reason IS NULL;
      ALTER TABLE public.dispute_appeals ALTER COLUMN reason SET NOT NULL;
    END IF;
  END IF;

  -- Map V5 evidence_urls -> evidence_keys
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_appeals' AND column_name = 'evidence_urls') THEN
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_appeals' AND column_name = 'evidence_keys') THEN
      ALTER TABLE public.dispute_appeals ADD COLUMN evidence_keys text[] NOT NULL DEFAULT '{}';
      UPDATE public.dispute_appeals SET evidence_keys = evidence_urls WHERE evidence_urls IS NOT NULL;
    END IF;
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_appeals' AND column_name = 'evidence_keys') THEN
    ALTER TABLE public.dispute_appeals ADD COLUMN evidence_keys text[] NOT NULL DEFAULT '{}';
  END IF;

  -- Map V5 created_at -> submitted_at
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_appeals' AND column_name = 'submitted_at') THEN
    ALTER TABLE public.dispute_appeals ADD COLUMN submitted_at timestamptz;
    UPDATE public.dispute_appeals SET submitted_at = COALESCE(created_at, now()) WHERE submitted_at IS NULL;
    ALTER TABLE public.dispute_appeals ALTER COLUMN submitted_at SET NOT NULL;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_appeals' AND column_name = 'assigned_reviewer_role') THEN
    ALTER TABLE public.dispute_appeals ADD COLUMN assigned_reviewer_role public.app_role;
    UPDATE public.dispute_appeals
    SET assigned_reviewer_role = CASE
      WHEN public.has_role(assigned_reviewer_id, 'owner') THEN 'owner'::public.app_role
      ELSE 'admin'::public.app_role
    END
    WHERE assigned_reviewer_id IS NOT NULL AND assigned_reviewer_role IS NULL;
  END IF;

  -- Relax legacy constraints
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_appeals' AND column_name = 'party') THEN
    ALTER TABLE public.dispute_appeals ALTER COLUMN party DROP NOT NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_appeals' AND column_name = 'submission_reason') THEN
    ALTER TABLE public.dispute_appeals ALTER COLUMN submission_reason DROP NOT NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_appeals' AND column_name = 'evidence_urls') THEN
    ALTER TABLE public.dispute_appeals ALTER COLUMN evidence_urls DROP NOT NULL;
  END IF;
END $$;

-- C. dispute_appeal_assignments (Migrate from V5 dispute_reviewer_assignments)
CREATE TABLE IF NOT EXISTS public.dispute_appeal_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  appeal_id uuid NOT NULL REFERENCES public.dispute_appeals(id) ON DELETE RESTRICT,
  dispute_id uuid NOT NULL REFERENCES public.disputes(id) ON DELETE RESTRICT,
  reviewer_id uuid NOT NULL REFERENCES public.profiles(id),
  reviewer_role public.app_role NOT NULL,
  assigned_by uuid NOT NULL REFERENCES public.profiles(id),
  action text NOT NULL DEFAULT 'assigned' CHECK (action IN ('assigned', 'reassigned', 'recused')),
  assignment_reason text,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'dispute_reviewer_assignments') THEN
    INSERT INTO public.dispute_appeal_assignments (
      id, appeal_id, dispute_id, reviewer_id, reviewer_role, assigned_by, action, assignment_reason, assigned_at, created_at
    )
    SELECT 
      ra.id,
      ra.appeal_id,
      ra.dispute_id,
      ra.reviewer_id,
      CASE 
        WHEN public.has_role(ra.reviewer_id, 'owner') OR ra.assignment_level = 3 THEN 'owner'::public.app_role
        ELSE 'admin'::public.app_role
      END AS reviewer_role,
      ra.assigned_by,
      COALESCE(ra.action, 'assigned'),
      'Migrated from V5 reviewer assignment history',
      ra.assigned_at,
      ra.created_at
    FROM public.dispute_reviewer_assignments ra
    ON CONFLICT (id) DO NOTHING;
  END IF;
END $$;

-- D. dispute_appeal_decisions
CREATE TABLE IF NOT EXISTS public.dispute_appeal_decisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  appeal_id uuid NOT NULL REFERENCES public.dispute_appeals(id) ON DELETE RESTRICT,
  dispute_id uuid NOT NULL REFERENCES public.disputes(id) ON DELETE RESTRICT,
  decided_by uuid NOT NULL REFERENCES public.profiles(id),
  decided_by_role public.app_role NOT NULL,
  appeal_level integer NOT NULL CHECK (appeal_level BETWEEN 1 AND 3),
  outcome text NOT NULL CHECK (outcome IN ('upheld', 'overturned', 'modified', 'remanded_for_investigation', 'dismissed')),
  findings text NOT NULL,
  corrective_actions text,
  refund_amount_cents integer NOT NULL DEFAULT 0,
  return_required boolean NOT NULL DEFAULT false,
  decided_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

DO $$
BEGIN
  -- Map V5 reviewer_id -> decided_by
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_appeal_decisions' AND column_name = 'reviewer_id') THEN
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_appeal_decisions' AND column_name = 'decided_by') THEN
      ALTER TABLE public.dispute_appeal_decisions ADD COLUMN decided_by uuid;
      UPDATE public.dispute_appeal_decisions SET decided_by = reviewer_id;
      ALTER TABLE public.dispute_appeal_decisions ALTER COLUMN decided_by SET NOT NULL;
    END IF;
  END IF;

  -- Map V5 reviewer_role -> decided_by_role
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_appeal_decisions' AND column_name = 'decided_by_role') THEN
    ALTER TABLE public.dispute_appeal_decisions ADD COLUMN decided_by_role public.app_role;
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_appeal_decisions' AND column_name = 'reviewer_role') THEN
      UPDATE public.dispute_appeal_decisions
      SET decided_by_role = CASE
        WHEN reviewer_role = 'owner' THEN 'owner'::public.app_role
        ELSE 'admin'::public.app_role
      END;
    ELSE
      UPDATE public.dispute_appeal_decisions
      SET decided_by_role = CASE
        WHEN public.has_role(decided_by, 'owner') THEN 'owner'::public.app_role
        ELSE 'admin'::public.app_role
      END;
    END IF;
    ALTER TABLE public.dispute_appeal_decisions ALTER COLUMN decided_by_role SET NOT NULL;
  END IF;

  -- Map V5 public_explanation -> findings
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_appeal_decisions' AND column_name = 'public_explanation') THEN
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_appeal_decisions' AND column_name = 'findings') THEN
      ALTER TABLE public.dispute_appeal_decisions ADD COLUMN findings text;
      UPDATE public.dispute_appeal_decisions SET findings = public_explanation;
      ALTER TABLE public.dispute_appeal_decisions ALTER COLUMN findings SET NOT NULL;
    END IF;
  END IF;

  -- V7 targeted correction: remove V5 outcome constraint BEFORE historical normalization.
  ALTER TABLE public.dispute_appeal_decisions DROP CONSTRAINT IF EXISTS dispute_appeal_decisions_outcome_check;

  -- Map V5 'remanded' outcome -> 'remanded_for_investigation'
  UPDATE public.dispute_appeal_decisions
  SET outcome = 'remanded_for_investigation'
  WHERE outcome = 'remanded';

  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_appeal_decisions' AND column_name = 'corrective_actions') THEN
    ALTER TABLE public.dispute_appeal_decisions ADD COLUMN corrective_actions text;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_appeal_decisions' AND column_name = 'refund_amount_cents') THEN
    ALTER TABLE public.dispute_appeal_decisions ADD COLUMN refund_amount_cents integer NOT NULL DEFAULT 0;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_appeal_decisions' AND column_name = 'return_required') THEN
    ALTER TABLE public.dispute_appeal_decisions ADD COLUMN return_required boolean NOT NULL DEFAULT false;
  END IF;

  -- Relax legacy constraints
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_appeal_decisions' AND column_name = 'reviewer_id') THEN
    ALTER TABLE public.dispute_appeal_decisions ALTER COLUMN reviewer_id DROP NOT NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_appeal_decisions' AND column_name = 'reviewer_role') THEN
    ALTER TABLE public.dispute_appeal_decisions ALTER COLUMN reviewer_role DROP NOT NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_appeal_decisions' AND column_name = 'public_explanation') THEN
    ALTER TABLE public.dispute_appeal_decisions ALTER COLUMN public_explanation DROP NOT NULL;
  END IF;
  ALTER TABLE public.dispute_appeal_decisions DROP CONSTRAINT IF EXISTS dispute_appeal_decisions_outcome_check;
  ALTER TABLE public.dispute_appeal_decisions DROP CONSTRAINT IF EXISTS dispute_appeal_decisions_reviewer_role_check;
  ALTER TABLE public.dispute_appeal_decisions ADD CONSTRAINT dispute_appeal_decisions_outcome_check
    CHECK (outcome IN ('upheld', 'overturned', 'modified', 'remanded_for_investigation', 'dismissed'));
END $$;

-- E. dispute_appeal_waivers
CREATE TABLE IF NOT EXISTS public.dispute_appeal_waivers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dispute_id uuid NOT NULL REFERENCES public.disputes(id) ON DELETE RESTRICT,
  waived_by uuid NOT NULL REFERENCES public.profiles(id),
  waiving_party text NOT NULL CHECK (waiving_party IN ('buyer', 'seller')),
  statement text NOT NULL,
  waived_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

DO $$
BEGIN
  -- Map V5 party -> waiving_party
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_appeal_waivers' AND column_name = 'party') THEN
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_appeal_waivers' AND column_name = 'waiving_party') THEN
      ALTER TABLE public.dispute_appeal_waivers ADD COLUMN waiving_party text;
      UPDATE public.dispute_appeal_waivers SET waiving_party = party;
      ALTER TABLE public.dispute_appeal_waivers ALTER COLUMN waiving_party SET NOT NULL;
    END IF;
  END IF;

  -- Map V5 statement from remaining_appeals_forfeited
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_appeal_waivers' AND column_name = 'statement') THEN
    ALTER TABLE public.dispute_appeal_waivers ADD COLUMN statement text;
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_appeal_waivers' AND column_name = 'remaining_appeals_forfeited') THEN
      UPDATE public.dispute_appeal_waivers
      SET statement = 'Voluntary waiver forfeiting ' || remaining_appeals_forfeited || ' remaining appeal(s)';
    END IF;
    UPDATE public.dispute_appeal_waivers SET statement = 'Voluntary waiver of all remaining dispute appeals' WHERE statement IS NULL;
    ALTER TABLE public.dispute_appeal_waivers ALTER COLUMN statement SET NOT NULL;
  END IF;

  -- Relax legacy constraints
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_appeal_waivers' AND column_name = 'party') THEN
    ALTER TABLE public.dispute_appeal_waivers ALTER COLUMN party DROP NOT NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_appeal_waivers' AND column_name = 'remaining_appeals_forfeited') THEN
    ALTER TABLE public.dispute_appeal_waivers ALTER COLUMN remaining_appeals_forfeited DROP NOT NULL;
  END IF;
END $$;

-- F. dispute_reopening_events
CREATE TABLE IF NOT EXISTS public.dispute_reopening_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dispute_id uuid NOT NULL REFERENCES public.disputes(id) ON DELETE RESTRICT,
  reopened_by uuid NOT NULL REFERENCES public.profiles(id),
  reopened_by_role public.app_role NOT NULL,
  appeal_decision_id uuid REFERENCES public.dispute_appeal_decisions(id),
  reason text NOT NULL,
  scope text NOT NULL,
  payout_relocked boolean NOT NULL DEFAULT true,
  reopened_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

DO $$
BEGIN
  -- Derive reopened_by_role
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_reopening_events' AND column_name = 'reopened_by_role') THEN
    ALTER TABLE public.dispute_reopening_events ADD COLUMN reopened_by_role public.app_role;
    UPDATE public.dispute_reopening_events
    SET reopened_by_role = CASE
      WHEN public.has_role(reopened_by, 'owner') THEN 'owner'::public.app_role
      ELSE 'admin'::public.app_role
    END;
    ALTER TABLE public.dispute_reopening_events ALTER COLUMN reopened_by_role SET NOT NULL;
  END IF;

  -- Map V5 reopen_reason -> reason
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_reopening_events' AND column_name = 'reopen_reason') THEN
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_reopening_events' AND column_name = 'reason') THEN
      ALTER TABLE public.dispute_reopening_events ADD COLUMN reason text;
      UPDATE public.dispute_reopening_events SET reason = reopen_reason;
      ALTER TABLE public.dispute_reopening_events ALTER COLUMN reason SET NOT NULL;
    END IF;
  END IF;

  -- Map V5 investigation_scope -> scope
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_reopening_events' AND column_name = 'investigation_scope') THEN
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_reopening_events' AND column_name = 'scope') THEN
      ALTER TABLE public.dispute_reopening_events ADD COLUMN scope text;
      UPDATE public.dispute_reopening_events SET scope = investigation_scope;
      ALTER TABLE public.dispute_reopening_events ALTER COLUMN scope SET NOT NULL;
    END IF;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_reopening_events' AND column_name = 'payout_relocked') THEN
    ALTER TABLE public.dispute_reopening_events ADD COLUMN payout_relocked boolean NOT NULL DEFAULT true;
  END IF;

  -- Actual V5 lacks the reference written by V7's appeal-remand handler.
  ALTER TABLE public.dispute_reopening_events ADD COLUMN IF NOT EXISTS appeal_decision_id uuid
    REFERENCES public.dispute_appeal_decisions(id) ON DELETE RESTRICT;

  -- Relax legacy constraints
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_reopening_events' AND column_name = 'reopen_reason') THEN
    ALTER TABLE public.dispute_reopening_events ALTER COLUMN reopen_reason DROP NOT NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_reopening_events' AND column_name = 'investigation_scope') THEN
    ALTER TABLE public.dispute_reopening_events ALTER COLUMN investigation_scope DROP NOT NULL;
  END IF;
END $$;

-- G. dispute_investigation_findings (Dedicated Investigation Findings Record)
CREATE TABLE IF NOT EXISTS public.dispute_investigation_findings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dispute_id uuid NOT NULL REFERENCES public.disputes(id) ON DELETE RESTRICT,
  reopening_id uuid NOT NULL REFERENCES public.dispute_reopening_events(id) ON DELETE RESTRICT,
  investigator_id uuid NOT NULL REFERENCES public.profiles(id),
  investigator_role public.app_role NOT NULL,
  findings text NOT NULL,
  corrective_action text NOT NULL,
  completed_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_investigation_reopening UNIQUE (reopening_id)
);

DO $$
BEGIN
  -- Map V5 findings_summary -> findings
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_investigation_findings' AND column_name = 'findings_summary') THEN
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_investigation_findings' AND column_name = 'findings') THEN
      ALTER TABLE public.dispute_investigation_findings ADD COLUMN findings text;
      UPDATE public.dispute_investigation_findings SET findings = findings_summary;
      ALTER TABLE public.dispute_investigation_findings ALTER COLUMN findings SET NOT NULL;
    END IF;
  END IF;

  -- Derive investigator_role
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_investigation_findings' AND column_name = 'investigator_role') THEN
    ALTER TABLE public.dispute_investigation_findings ADD COLUMN investigator_role public.app_role;
    UPDATE public.dispute_investigation_findings
    SET investigator_role = CASE
      WHEN public.has_role(investigator_id, 'owner') THEN 'owner'::public.app_role
      ELSE 'admin'::public.app_role
    END;
    ALTER TABLE public.dispute_investigation_findings ALTER COLUMN investigator_role SET NOT NULL;
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_investigation_findings' AND column_name = 'findings_summary') THEN
    ALTER TABLE public.dispute_investigation_findings ALTER COLUMN findings_summary DROP NOT NULL;
  END IF;
END $$;

-- H. dispute_closure_events
CREATE TABLE IF NOT EXISTS public.dispute_closure_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dispute_id uuid NOT NULL REFERENCES public.disputes(id) ON DELETE RESTRICT,
  closed_by uuid NOT NULL REFERENCES public.profiles(id),
  closer_role public.app_role NOT NULL,
  closure_reason text NOT NULL,
  buyer_appeals_exhausted boolean NOT NULL,
  seller_appeals_exhausted boolean NOT NULL,
  buyer_waived boolean NOT NULL,
  seller_waived boolean NOT NULL,
  payout_released boolean NOT NULL,
  order_payout_released boolean NOT NULL DEFAULT false,
  closed_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

DO $$
BEGIN
  -- Map V5 closure_summary -> closure_reason
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_closure_events' AND column_name = 'closure_summary') THEN
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_closure_events' AND column_name = 'closure_reason') THEN
      ALTER TABLE public.dispute_closure_events ADD COLUMN closure_reason text;
      UPDATE public.dispute_closure_events SET closure_reason = closure_summary;
      ALTER TABLE public.dispute_closure_events ALTER COLUMN closure_reason SET NOT NULL;
    END IF;
  END IF;

  -- Derive closer_role
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_closure_events' AND column_name = 'closer_role') THEN
    ALTER TABLE public.dispute_closure_events ADD COLUMN closer_role public.app_role;
    UPDATE public.dispute_closure_events
    SET closer_role = CASE
      WHEN public.has_role(closed_by, 'owner') THEN 'owner'::public.app_role
      ELSE 'admin'::public.app_role
    END;
    ALTER TABLE public.dispute_closure_events ALTER COLUMN closer_role SET NOT NULL;
  END IF;

  -- Reconcile boolean tracking columns
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_closure_events' AND column_name = 'buyer_appeals_exhausted') THEN
    ALTER TABLE public.dispute_closure_events ADD COLUMN buyer_appeals_exhausted boolean NOT NULL DEFAULT true;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_closure_events' AND column_name = 'seller_appeals_exhausted') THEN
    ALTER TABLE public.dispute_closure_events ADD COLUMN seller_appeals_exhausted boolean NOT NULL DEFAULT true;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_closure_events' AND column_name = 'buyer_waived') THEN
    ALTER TABLE public.dispute_closure_events ADD COLUMN buyer_waived boolean NOT NULL DEFAULT false;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_closure_events' AND column_name = 'seller_waived') THEN
    ALTER TABLE public.dispute_closure_events ADD COLUMN seller_waived boolean NOT NULL DEFAULT false;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_closure_events' AND column_name = 'order_payout_released') THEN
    ALTER TABLE public.dispute_closure_events ADD COLUMN order_payout_released boolean NOT NULL DEFAULT false;
    UPDATE public.dispute_closure_events SET order_payout_released = payout_released;
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_closure_events' AND column_name = 'closure_summary') THEN
    ALTER TABLE public.dispute_closure_events ALTER COLUMN closure_summary DROP NOT NULL;
  END IF;
END $$;

-- I. dispute_internal_notes
CREATE TABLE IF NOT EXISTS public.dispute_internal_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dispute_id uuid NOT NULL REFERENCES public.disputes(id) ON DELETE RESTRICT,
  author_id uuid REFERENCES public.profiles(id),
  author_role public.app_role,
  note text NOT NULL,
  is_historical_unattributed boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

DO $$
BEGIN
  -- Map V5 note_text -> note
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_internal_notes' AND column_name = 'note_text') THEN
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_internal_notes' AND column_name = 'note') THEN
      ALTER TABLE public.dispute_internal_notes ADD COLUMN note text;
      UPDATE public.dispute_internal_notes SET note = note_text;
      ALTER TABLE public.dispute_internal_notes ALTER COLUMN note SET NOT NULL;
    END IF;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_internal_notes' AND column_name = 'is_historical_unattributed') THEN
    ALTER TABLE public.dispute_internal_notes ADD COLUMN is_historical_unattributed boolean NOT NULL DEFAULT false;
    UPDATE public.dispute_internal_notes SET is_historical_unattributed = true WHERE author_id IS NULL;
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dispute_internal_notes' AND column_name = 'note_text') THEN
    ALTER TABLE public.dispute_internal_notes ALTER COLUMN note_text DROP NOT NULL;
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 5. Append-Only Integrity Triggers on All Audit Tables
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_audit_record_append_only()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'Audit records are immutable and cannot be updated or deleted.';
END;
$$;

CREATE TRIGGER trg_initial_decisions_append_only
BEFORE UPDATE OR DELETE ON public.dispute_initial_decisions
FOR EACH ROW EXECUTE FUNCTION public.enforce_audit_record_append_only();

CREATE TRIGGER trg_appeals_delete_block
BEFORE DELETE ON public.dispute_appeals
FOR EACH ROW EXECUTE FUNCTION public.enforce_audit_record_append_only();

CREATE TRIGGER trg_appeal_assignments_append_only
BEFORE UPDATE OR DELETE ON public.dispute_appeal_assignments
FOR EACH ROW EXECUTE FUNCTION public.enforce_audit_record_append_only();

CREATE TRIGGER trg_appeal_decisions_append_only
BEFORE UPDATE OR DELETE ON public.dispute_appeal_decisions
FOR EACH ROW EXECUTE FUNCTION public.enforce_audit_record_append_only();

CREATE TRIGGER trg_appeal_waivers_append_only
BEFORE UPDATE OR DELETE ON public.dispute_appeal_waivers
FOR EACH ROW EXECUTE FUNCTION public.enforce_audit_record_append_only();

CREATE TRIGGER trg_reopening_events_append_only
BEFORE UPDATE OR DELETE ON public.dispute_reopening_events
FOR EACH ROW EXECUTE FUNCTION public.enforce_audit_record_append_only();

CREATE TRIGGER trg_investigation_findings_append_only
BEFORE UPDATE OR DELETE ON public.dispute_investigation_findings
FOR EACH ROW EXECUTE FUNCTION public.enforce_audit_record_append_only();

CREATE TRIGGER trg_closure_events_append_only
BEFORE UPDATE OR DELETE ON public.dispute_closure_events
FOR EACH ROW EXECUTE FUNCTION public.enforce_audit_record_append_only();

CREATE TRIGGER trg_internal_notes_append_only
BEFORE UPDATE OR DELETE ON public.dispute_internal_notes
FOR EACH ROW EXECUTE FUNCTION public.enforce_audit_record_append_only();

-- Protect immutable submission fields on dispute_appeals while allowing controlled workflow status updates
CREATE OR REPLACE FUNCTION public.protect_dispute_appeal_submission()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF (NEW.dispute_id IS DISTINCT FROM OLD.dispute_id) OR
       (NEW.appellant_id IS DISTINCT FROM OLD.appellant_id) OR
       (NEW.appellant_party IS DISTINCT FROM OLD.appellant_party) OR
       (NEW.appeal_level IS DISTINCT FROM OLD.appeal_level) OR
       (NEW.party_appeal_number IS DISTINCT FROM OLD.party_appeal_number) OR
       (NEW.reason IS DISTINCT FROM OLD.reason) OR
       (NEW.evidence_keys IS DISTINCT FROM OLD.evidence_keys) OR
       (NEW.submitted_at IS DISTINCT FROM OLD.submitted_at) THEN
      RAISE EXCEPTION 'Appeal submission fields are immutable and cannot be modified.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_appeals_protect_submission ON public.dispute_appeals;
CREATE TRIGGER trg_appeals_protect_submission
BEFORE UPDATE ON public.dispute_appeals
FOR EACH ROW EXECUTE FUNCTION public.protect_dispute_appeal_submission();

-- ----------------------------------------------------------------------------
-- 6. Dispute Table Integrity Trigger (SECURITY INVOKER - Anti-Spoofing)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.protect_dispute_table_integrity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Dispute records cannot be deleted. All disputes must be preserved in permanent audit logs.';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    -- In SECURITY INVOKER: direct client queries execute under CURRENT_USER = 'authenticated'.
    -- Authorized workflow RPCs (which are SECURITY DEFINER) execute under 'postgres'.
    IF CURRENT_USER = 'authenticated' THEN
      IF (NEW.buyer_appeal_count IS DISTINCT FROM OLD.buyer_appeal_count) OR
         (NEW.seller_appeal_count IS DISTINCT FROM OLD.seller_appeal_count) OR
         (NEW.buyer_appeals_waived IS DISTINCT FROM OLD.buyer_appeals_waived) OR
         (NEW.seller_appeals_waived IS DISTINCT FROM OLD.seller_appeals_waived) OR
         (NEW.buyer_id IS DISTINCT FROM OLD.buyer_id) OR
         (NEW.seller_id IS DISTINCT FROM OLD.seller_id) OR
         (NEW.status IS DISTINCT FROM OLD.status) OR
         (NEW.initial_decision_recorded IS DISTINCT FROM OLD.initial_decision_recorded) OR
         (NEW.is_reopened IS DISTINCT FROM OLD.is_reopened) OR
         (NEW.investigation_active IS DISTINCT FROM OLD.investigation_active) OR
         (NEW.current_reopen_event_id IS DISTINCT FROM OLD.current_reopen_event_id) THEN
        RAISE EXCEPTION 'Direct client updates to dispute workflow, identity, appeal, or payout fields are prohibited.';
      END IF;
    END IF;

    -- Also check internal setting when running under postgres context
    IF current_setting('pullbid.internal_dispute_rpc', true) IS DISTINCT FROM 'active' THEN
      IF (NEW.buyer_appeal_count IS DISTINCT FROM OLD.buyer_appeal_count) OR
         (NEW.seller_appeal_count IS DISTINCT FROM OLD.seller_appeal_count) OR
         (NEW.buyer_appeals_waived IS DISTINCT FROM OLD.buyer_appeals_waived) OR
         (NEW.seller_appeals_waived IS DISTINCT FROM OLD.seller_appeals_waived) OR
         (NEW.buyer_id IS DISTINCT FROM OLD.buyer_id) OR
         (NEW.seller_id IS DISTINCT FROM OLD.seller_id) OR
         (NEW.status IS DISTINCT FROM OLD.status) OR
         (NEW.initial_decision_recorded IS DISTINCT FROM OLD.initial_decision_recorded) OR
         (NEW.is_reopened IS DISTINCT FROM OLD.is_reopened) OR
         (NEW.investigation_active IS DISTINCT FROM OLD.investigation_active) OR
         (NEW.current_reopen_event_id IS DISTINCT FROM OLD.current_reopen_event_id) THEN
        RAISE EXCEPTION 'Direct updates to dispute workflow, identity, appeal, or payout fields are prohibited without authorized internal context.';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_disputes_protect_integrity ON public.disputes;
CREATE TRIGGER trg_disputes_protect_integrity
BEFORE UPDATE OR DELETE ON public.disputes
FOR EACH ROW EXECUTE FUNCTION public.protect_dispute_table_integrity();

-- ----------------------------------------------------------------------------
-- 7. Storage Evidence Validation Helper (Private & Secure - Internal Only)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.validate_dispute_evidence_objects(
  p_dispute_id uuid,
  p_user_id uuid,
  p_keys text[]
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_key text;
  v_bucket text := 'dispute-evidence';
  v_obj_record record;
  v_expected_prefix text;
BEGIN
  -- Strict caller boundary:
  -- If called with an authenticated session, the caller MUST either match p_user_id or possess staff authority.
  IF auth.uid() IS NOT NULL AND auth.uid() IS DISTINCT FROM p_user_id THEN
    IF NOT public.has_role(auth.uid(), 'admin') AND NOT public.has_role(auth.uid(), 'owner') THEN
      RAISE EXCEPTION 'Unauthorized: Caller % cannot validate evidence on behalf of user %.', auth.uid(), p_user_id;
    END IF;
  END IF;

  IF p_keys IS NULL OR array_length(p_keys, 1) IS NULL THEN
    RETURN true;
  END IF;

  IF array_length(p_keys, 1) > 10 THEN
    RAISE EXCEPTION 'Maximum of 10 evidence objects allowed per submission.';
  END IF;

  v_expected_prefix := 'disputes/' || p_dispute_id::text || '/' || p_user_id::text || '/';

  FOREACH v_key IN ARRAY p_keys
  LOOP
    IF v_key ~ '^https?://' THEN
      RAISE EXCEPTION 'External URLs are prohibited. Evidence must be uploaded to private dispute-evidence storage.';
    END IF;

    IF NOT (v_key LIKE v_expected_prefix || '%') THEN
      RAISE EXCEPTION 'Evidence object key % is not scoped to this dispute and caller.', v_key;
    END IF;

    -- Verify object exists in storage.objects
    SELECT name, owner, owner_id, metadata
    INTO v_obj_record
    FROM storage.objects
    WHERE bucket_id = v_bucket AND name = v_key;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Evidence object % was not found in private storage bucket %.', v_key, v_bucket;
    END IF;

    -- Verify caller ownership
    IF v_obj_record.owner IS DISTINCT FROM p_user_id AND 
       v_obj_record.owner_id IS DISTINCT FROM p_user_id::text THEN
      RAISE EXCEPTION 'Caller does not own evidence object %.', v_key;
    END IF;

    -- Check MIME type
    IF NOT (v_obj_record.metadata->>'mimetype' IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')) THEN
      RAISE EXCEPTION 'Unsupported MIME type for evidence object: %.', v_obj_record.metadata->>'mimetype';
    END IF;

    -- Check size limit (20MB)
    IF (v_obj_record.metadata->>'size')::bigint > 20971520 THEN
      RAISE EXCEPTION 'Evidence object % exceeds 20MB limit.', v_key;
    END IF;
  END LOOP;

  RETURN true;
END;
$$;

-- Restrict execution: Revoke from PUBLIC, anon, and authenticated so ordinary clients cannot call directly.
-- Only trusted internal workflows (running under postgres/service_role) or authorized database functions can invoke it.
REVOKE ALL ON FUNCTION public.validate_dispute_evidence_objects(uuid, uuid, text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.validate_dispute_evidence_objects(uuid, uuid, text[]) TO service_role;

-- ----------------------------------------------------------------------------
-- 8. Drop Obsolete Legacy V5 Function Overloads
-- ----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.record_initial_dispute_decision(uuid, text, text, text);
DROP FUNCTION IF EXISTS public.record_appeal_decision(uuid, text, text, text);
DROP FUNCTION IF EXISTS public.assign_appeal_reviewer(uuid, uuid);
DROP FUNCTION IF EXISTS public.submit_appeal_waiver(uuid);
DROP FUNCTION IF EXISTS public.waive_dispute_appeal_rights(uuid);
DROP FUNCTION IF EXISTS public.waive_dispute_appeal_rights(uuid, text);
DROP FUNCTION IF EXISTS public.reopen_dispute_investigation(uuid, text, text);
DROP FUNCTION IF EXISTS public.close_dispute_and_release_payout(uuid, text);
DROP FUNCTION IF EXISTS public.complete_reopened_investigation(uuid, text, text);
-- Revoke every remaining overload before recreating/granting the explicit V7 signatures.
DO $cleanup$
DECLARE r record;
BEGIN
  FOR r IN SELECT p.oid::regprocedure AS signature FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND (
      p.proname LIKE '%dispute%' OR p.proname IN ('assign_appeal_reviewer',
      'record_appeal_decision', 'submit_appeal_waiver', 'complete_reopened_investigation'))
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', r.signature);
  END LOOP;
END $cleanup$;
DROP FUNCTION IF EXISTS public.record_initial_dispute_decision(uuid, text, text, integer, text);
DROP FUNCTION IF EXISTS public.record_initial_dispute_decision(uuid, text, integer, text, text);
DROP FUNCTION IF EXISTS public.submit_dispute_appeal(uuid, text, text[]);
DROP FUNCTION IF EXISTS public.submit_dispute_appeal(uuid, text, text, text[]);
DROP FUNCTION IF EXISTS public.assign_appeal_reviewer(uuid, uuid, text);
DROP FUNCTION IF EXISTS public.assign_appeal_reviewer(uuid, uuid, text, text);
DROP FUNCTION IF EXISTS public.record_appeal_decision(uuid, text, text, integer, text);
DROP FUNCTION IF EXISTS public.record_appeal_decision(uuid, text, text, text, integer, text);
DROP FUNCTION IF EXISTS public.submit_appeal_waiver(uuid, text, text);
DROP FUNCTION IF EXISTS public.reopen_dispute(uuid, text, text);
DROP FUNCTION IF EXISTS public.reopen_dispute_for_investigation(uuid, text, text);
DROP FUNCTION IF EXISTS public.close_dispute_and_reconcile_payout(uuid, text);
DROP FUNCTION IF EXISTS public.close_dispute_formal(uuid, text, text, boolean);
DROP FUNCTION IF EXISTS public.complete_reopened_investigation(uuid, text, text, text);

-- ----------------------------------------------------------------------------
-- 9. Workflow RPC: Manual Reconciliation of Historical Disputes
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reconcile_dispute_participants(
  p_dispute_id uuid,
  p_buyer_id uuid,
  p_seller_id uuid,
  p_order_id uuid DEFAULT NULL,
  p_notes text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller uuid := auth.uid();
  v_role public.app_role;
BEGIN
  IF public.has_role(v_caller, 'owner') THEN
    v_role := 'owner';
  ELSIF public.has_role(v_caller, 'admin') THEN
    v_role := 'admin';
  ELSE
    RAISE EXCEPTION 'Access denied. Participant reconciliation requires administrator or owner authority.';
  END IF;

  IF p_buyer_id IS NULL OR p_seller_id IS NULL THEN
    RAISE EXCEPTION 'Both buyer_id and seller_id must be provided.';
  END IF;

  IF p_buyer_id = p_seller_id THEN
    RAISE EXCEPTION 'Buyer and seller cannot be the same user.';
  END IF;

  PERFORM set_config('pullbid.internal_dispute_rpc', 'active', true);

  UPDATE public.disputes
  SET 
    buyer_id = p_buyer_id,
    seller_id = p_seller_id,
    order_id = COALESCE(p_order_id, order_id),
    requires_manual_reconciliation = false,
    updated_at = now()
  WHERE id = p_dispute_id;

  PERFORM set_config('pullbid.internal_dispute_rpc', 'inactive', true);

  INSERT INTO public.dispute_internal_notes (
    dispute_id, author_id, author_role, note, is_historical_unattributed, created_at
  ) VALUES (
    p_dispute_id, v_caller, v_role,
    'Reconciled participants. Buyer: ' || p_buyer_id || ', Seller: ' || p_seller_id || 
    CASE WHEN p_notes IS NOT NULL THEN '. Notes: ' || p_notes ELSE '' END,
    false, now()
  );

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.reconcile_dispute_participants(uuid, uuid, uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reconcile_dispute_participants(uuid, uuid, uuid, uuid, text) TO authenticated;

-- ----------------------------------------------------------------------------
-- 10. Workflow RPC: Record Initial Dispute Decision (Admin Only)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_initial_dispute_decision(
  p_dispute_id uuid,
  p_outcome text,
  p_summary text,
  p_awarded_amount_cents integer DEFAULT 0,
  p_requires_return boolean DEFAULT false
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller uuid := auth.uid();
  v_dispute public.disputes%ROWTYPE;
  v_decision_id uuid;
BEGIN
  IF public.has_role(v_caller, 'owner') THEN
    RAISE EXCEPTION 'Platform owner is reserved for Level 3 appeals and cannot record initial decisions.';
  END IF;

  IF NOT public.has_role(v_caller, 'admin') THEN
    RAISE EXCEPTION 'Initial decisions must be made by an authorized administrator.';
  END IF;

  IF length(btrim(COALESCE(p_summary, ''))) < 20 THEN
    RAISE EXCEPTION 'Decision summary must be at least 20 characters.';
  END IF;

  -- Lock dispute FOR UPDATE
  SELECT * INTO v_dispute FROM public.disputes WHERE id = p_dispute_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Dispute not found.';
  END IF;

  IF v_dispute.initial_decision_recorded THEN
    RAISE EXCEPTION 'An initial decision has already been recorded for this dispute.';
  END IF;

  IF v_dispute.status IN ('closed', 'dismissed') THEN
    RAISE EXCEPTION 'Cannot record decision on a closed or dismissed dispute.';
  END IF;

  -- Insert immutable initial decision record
  INSERT INTO public.dispute_initial_decisions (
    dispute_id, decided_by, decided_by_role, outcome, summary,
    awarded_amount_cents, requires_return, decided_at
  ) VALUES (
    p_dispute_id, v_caller, 'admin', p_outcome, p_summary,
    p_awarded_amount_cents, p_requires_return, now()
  ) RETURNING id INTO v_decision_id;

  -- Update dispute state under authorized context
  PERFORM set_config('pullbid.internal_dispute_rpc', 'active', true);

  UPDATE public.disputes
  SET 
    initial_decision_recorded = true,
    status = 'under_review',
    updated_at = now()
  WHERE id = p_dispute_id;

  PERFORM set_config('pullbid.internal_dispute_rpc', 'inactive', true);

  RETURN v_decision_id;
END;
$$;

REVOKE ALL ON FUNCTION public.record_initial_dispute_decision(uuid, text, text, integer, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_initial_dispute_decision(uuid, text, text, integer, boolean) TO authenticated;

-- ----------------------------------------------------------------------------
-- 11. Workflow RPC: Submit Dispute Appeal (Participant Only)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_dispute_appeal(
  p_dispute_id uuid,
  p_reason text,
  p_evidence_keys text[] DEFAULT '{}'
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller uuid := auth.uid();
  v_dispute public.disputes%ROWTYPE;
  v_party text;
  v_current_count integer;
  v_next_level integer;
  v_appeal_id uuid;
BEGIN
  IF v_caller IS NULL THEN
    RAISE EXCEPTION 'Authentication required to submit an appeal.';
  END IF;

  IF length(btrim(COALESCE(p_reason, ''))) < 30 THEN
    RAISE EXCEPTION 'Appeal reason must be at least 30 characters.';
  END IF;

  -- 1. Lock parent dispute FOR UPDATE
  SELECT * INTO v_dispute FROM public.disputes WHERE id = p_dispute_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Dispute not found.';
  END IF;

  IF v_dispute.requires_manual_reconciliation THEN
    RAISE EXCEPTION 'Cannot appeal dispute: Historical participants must be reconciled by staff first.';
  END IF;

  -- 2. Derive party strictly from dispute record
  IF v_dispute.buyer_id = v_caller THEN
    v_party := 'buyer';
    v_current_count := v_dispute.buyer_appeal_count;
    IF v_dispute.buyer_appeals_waived THEN
      RAISE EXCEPTION 'Buyer has previously waived further appeal rights.';
    END IF;
  ELSIF v_dispute.seller_id = v_caller THEN
    v_party := 'seller';
    v_current_count := v_dispute.seller_appeal_count;
    IF v_dispute.seller_appeals_waived THEN
      RAISE EXCEPTION 'Seller has previously waived further appeal rights.';
    END IF;
  ELSE
    RAISE EXCEPTION 'Access denied. Caller is neither the buyer nor seller on this dispute.';
  END IF;

  -- 3. Check appeal quota
  IF v_current_count >= 3 THEN
    RAISE EXCEPTION 'Maximum of 3 appeals already reached for % track.', v_party;
  END IF;

  v_next_level := v_current_count + 1;

  -- 4. Check that prior appeal on this track has concluded
  IF v_current_count > 0 THEN
    IF EXISTS (
      SELECT 1 FROM public.dispute_appeals
      WHERE dispute_id = p_dispute_id
        AND appellant_party = v_party
        AND status NOT IN ('decided', 'dismissed')
    ) THEN
      RAISE EXCEPTION 'Cannot submit appeal: Prior appeal on this track is still pending review.';
    END IF;
  END IF;

  -- 5. Check dispute state
  IF NOT v_dispute.initial_decision_recorded THEN
    RAISE EXCEPTION 'Cannot submit appeal before initial decision is recorded.';
  END IF;

  IF v_dispute.status IN ('closed', 'dismissed') THEN
    RAISE EXCEPTION 'Cannot submit appeal on a closed or dismissed dispute.';
  END IF;

  -- 6. Validate storage evidence objects (Internal helper)
  PERFORM public.validate_dispute_evidence_objects(p_dispute_id, v_caller, p_evidence_keys);

  -- 7. Insert appeal row
  INSERT INTO public.dispute_appeals (
    dispute_id, appellant_id, appellant_party, appeal_level, 
    party_appeal_number, reason, evidence_keys, status, submitted_at
  ) VALUES (
    p_dispute_id, v_caller, v_party, v_next_level,
    v_next_level, p_reason, p_evidence_keys, 'submitted', now()
  ) RETURNING id INTO v_appeal_id;

  -- 8. Increment party counter under authorized context
  PERFORM set_config('pullbid.internal_dispute_rpc', 'active', true);

  IF v_party = 'buyer' THEN
    UPDATE public.disputes
    SET buyer_appeal_count = v_next_level, updated_at = now()
    WHERE id = p_dispute_id;
  ELSE
    UPDATE public.disputes
    SET seller_appeal_count = v_next_level, updated_at = now()
    WHERE id = p_dispute_id;
  END IF;

  PERFORM set_config('pullbid.internal_dispute_rpc', 'inactive', true);

  RETURN v_appeal_id;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_dispute_appeal(uuid, text, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_dispute_appeal(uuid, text, text[]) TO authenticated;

-- ----------------------------------------------------------------------------
-- 12. Workflow RPC: Assign Appeal Reviewer (Independence Enforced)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.assign_appeal_reviewer(
  p_appeal_id uuid,
  p_reviewer_id uuid,
  p_assignment_reason text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller uuid := auth.uid();
  v_caller_role public.app_role;
  v_appeal public.dispute_appeals%ROWTYPE;
  v_dispute public.disputes%ROWTYPE;
  v_reviewer_role public.app_role;
  v_action text := 'assigned';
BEGIN
  IF public.has_role(v_caller, 'owner') THEN
    v_caller_role := 'owner';
  ELSIF public.has_role(v_caller, 'admin') THEN
    v_caller_role := 'admin';
  ELSE
    RAISE EXCEPTION 'Access denied. Reviewer assignment requires administrator or owner authority.';
  END IF;

  -- 1. Look up parent dispute ID
  SELECT dispute_id INTO v_dispute.id FROM public.dispute_appeals WHERE id = p_appeal_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Appeal not found.';
  END IF;

  -- 2. Lock parent dispute FOR UPDATE
  SELECT * INTO v_dispute FROM public.disputes WHERE id = v_dispute.id FOR UPDATE;

  -- 3. Reload and lock appeal row FOR UPDATE
  SELECT * INTO v_appeal FROM public.dispute_appeals WHERE id = p_appeal_id FOR UPDATE;

  IF v_appeal.status IN ('decided', 'dismissed') THEN
    RAISE EXCEPTION 'Cannot assign reviewer to an appeal that is already decided or dismissed.';
  END IF;

  -- 4. Reviewer eligibility checks
  IF public.has_role(p_reviewer_id, 'owner') THEN
    v_reviewer_role := 'owner';
  ELSIF public.has_role(p_reviewer_id, 'admin') THEN
    v_reviewer_role := 'admin';
  ELSE
    RAISE EXCEPTION 'Designated reviewer must hold administrator or owner role.';
  END IF;

  -- Level 3 must be assigned exclusively to platform owner
  IF v_appeal.appeal_level = 3 THEN
    IF v_reviewer_role <> 'owner' THEN
      RAISE EXCEPTION 'Level 3 appeals are reserved exclusively for the platform owner.';
    END IF;
  ELSE
    IF v_reviewer_role = 'owner' THEN
      RAISE EXCEPTION 'Platform owner is reserved for Level 3 appeals and cannot be assigned to Level 1 or 2.';
    END IF;
  END IF;

  -- Reviewer independence checks
  -- Cannot be a dispute participant
  IF p_reviewer_id IN (v_dispute.buyer_id, v_dispute.seller_id) THEN
    RAISE EXCEPTION 'Reviewer independence violation: Reviewer is a participant on this dispute.';
  END IF;

  -- Cannot have made the initial decision
  IF EXISTS (
    SELECT 1 FROM public.dispute_initial_decisions
    WHERE dispute_id = v_dispute.id AND decided_by = p_reviewer_id
  ) THEN
    RAISE EXCEPTION 'Reviewer independence violation: User recorded the initial decision on this dispute.';
  END IF;

  -- Cannot have handled any previous appeal on this dispute across either track
  IF EXISTS (
    SELECT 1 FROM public.dispute_appeal_assignments
    WHERE dispute_id = v_dispute.id AND reviewer_id = p_reviewer_id AND appeal_id <> p_appeal_id
  ) THEN
    RAISE EXCEPTION 'Reviewer independence violation: Reviewer previously handled an appeal on this dispute.';
  END IF;

  IF v_appeal.assigned_reviewer_id IS NOT NULL THEN
    v_action := 'reassigned';
  END IF;

  -- Record assignment in immutable audit table
  INSERT INTO public.dispute_appeal_assignments (
    appeal_id, dispute_id, reviewer_id, reviewer_role, assigned_by, action, assignment_reason, assigned_at
  ) VALUES (
    p_appeal_id, v_dispute.id, p_reviewer_id, v_reviewer_role, v_caller, v_action, p_assignment_reason, now()
  );

  -- Update appeal workflow state
  UPDATE public.dispute_appeals
  SET 
    assigned_reviewer_id = p_reviewer_id,
    assigned_reviewer_role = v_reviewer_role,
    assigned_at = now(),
    status = 'assigned'
  WHERE id = p_appeal_id;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.assign_appeal_reviewer(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.assign_appeal_reviewer(uuid, uuid, text) TO authenticated;

-- ----------------------------------------------------------------------------
-- 13. Workflow RPC: Record Appeal Decision (Strict Role & Assignment Check)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_appeal_decision(
  p_appeal_id uuid,
  p_outcome text,
  p_findings text,
  p_corrective_actions text DEFAULT NULL,
  p_refund_amount_cents integer DEFAULT 0,
  p_return_required boolean DEFAULT false
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller uuid := auth.uid();
  v_caller_role public.app_role;
  v_appeal public.dispute_appeals%ROWTYPE;
  v_dispute public.disputes%ROWTYPE;
  v_decision_id uuid;
  v_reopen_event_id uuid;
BEGIN
  IF p_outcome NOT IN ('upheld', 'overturned', 'modified', 'remanded_for_investigation', 'dismissed') THEN
    RAISE EXCEPTION 'Invalid appeal outcome: %.', p_outcome;
  END IF;

  IF length(btrim(COALESCE(p_findings, ''))) < 30 THEN
    RAISE EXCEPTION 'Appeal findings must be at least 30 characters.';
  END IF;

  -- 1. Look up parent dispute ID
  SELECT dispute_id INTO v_dispute.id FROM public.dispute_appeals WHERE id = p_appeal_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Appeal not found.';
  END IF;

  -- 2. Lock parent dispute FOR UPDATE
  SELECT * INTO v_dispute FROM public.disputes WHERE id = v_dispute.id FOR UPDATE;

  -- 3. Reload and lock appeal row FOR UPDATE
  SELECT * INTO v_appeal FROM public.dispute_appeals WHERE id = p_appeal_id FOR UPDATE;

  IF v_appeal.status IN ('decided', 'dismissed') THEN
    RAISE EXCEPTION 'This appeal has already received a final decision.';
  END IF;

  -- 4. Check assigned reviewer matches caller
  IF v_appeal.assigned_reviewer_id IS DISTINCT FROM v_caller THEN
    RAISE EXCEPTION 'Access denied: Caller is not the assigned reviewer for this appeal.';
  END IF;

  -- 5. Revalidate role at decision time
  IF v_appeal.appeal_level = 3 THEN
    IF NOT public.has_role(v_caller, 'owner') THEN
      RAISE EXCEPTION 'Level 3 decisions require verified platform owner role at decision time.';
    END IF;
    v_caller_role := 'owner';
  ELSE
    IF NOT public.has_role(v_caller, 'admin') THEN
      RAISE EXCEPTION 'Level 1 and 2 decisions require verified administrator role at decision time.';
    END IF;
    v_caller_role := 'admin';
  END IF;

  -- 6. Insert immutable appeal decision
  INSERT INTO public.dispute_appeal_decisions (
    appeal_id, dispute_id, decided_by, decided_by_role, appeal_level,
    outcome, findings, corrective_actions, refund_amount_cents, return_required, decided_at
  ) VALUES (
    p_appeal_id, v_dispute.id, v_caller, v_caller_role, v_appeal.appeal_level,
    p_outcome, p_findings, p_corrective_actions, p_refund_amount_cents, p_return_required, now()
  ) RETURNING id INTO v_decision_id;

  -- 7. Update appeal status
  UPDATE public.dispute_appeals
  SET status = 'decided'
  WHERE id = p_appeal_id;

  -- 8. If remanded for investigation, reopen dispute and record reopening event
  IF p_outcome = 'remanded_for_investigation' THEN
    INSERT INTO public.dispute_reopening_events (
      dispute_id, reopened_by, reopened_by_role, appeal_decision_id,
      reason, scope, payout_relocked, reopened_at
    ) VALUES (
      v_dispute.id, v_caller, v_caller_role, v_decision_id,
      'Appeal Level ' || v_appeal.appeal_level || ' remanded dispute for reinvestigation',
      p_findings, true, now()
    ) RETURNING id INTO v_reopen_event_id;

    PERFORM set_config('pullbid.internal_dispute_rpc', 'active', true);

    UPDATE public.disputes
    SET 
      is_reopened = true,
      investigation_active = true,
      current_reopen_event_id = v_reopen_event_id,
      payout_held = true,
      status = 'reopened',
      updated_at = now()
    WHERE id = v_dispute.id;

    PERFORM set_config('pullbid.internal_dispute_rpc', 'inactive', true);
  END IF;

  RETURN v_decision_id;
END;
$$;

REVOKE ALL ON FUNCTION public.record_appeal_decision(uuid, text, text, text, integer, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_appeal_decision(uuid, text, text, text, integer, boolean) TO authenticated;

-- ----------------------------------------------------------------------------
-- 14. Workflow RPC: Voluntary Appeal Waiver
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_appeal_waiver(
  p_dispute_id uuid,
  p_statement text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller uuid := auth.uid();
  v_dispute public.disputes%ROWTYPE;
  v_party text;
  v_waiver_id uuid;
BEGIN
  IF v_caller IS NULL THEN
    RAISE EXCEPTION 'Authentication required to submit an appeal waiver.';
  END IF;

  IF length(btrim(COALESCE(p_statement, ''))) < 15 THEN
    RAISE EXCEPTION 'Waiver statement must be at least 15 characters.';
  END IF;

  -- Lock parent dispute FOR UPDATE
  SELECT * INTO v_dispute FROM public.disputes WHERE id = p_dispute_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Dispute not found.';
  END IF;

  IF NOT v_dispute.initial_decision_recorded THEN
    RAISE EXCEPTION 'Cannot waive appeals before an initial decision is recorded.';
  END IF;

  -- Derive party
  IF v_dispute.buyer_id = v_caller THEN
    v_party := 'buyer';
    IF v_dispute.buyer_appeals_waived THEN
      RAISE EXCEPTION 'Buyer has already submitted an appeal waiver.';
    END IF;
  ELSIF v_dispute.seller_id = v_caller THEN
    v_party := 'seller';
    IF v_dispute.seller_appeals_waived THEN
      RAISE EXCEPTION 'Seller has already submitted an appeal waiver.';
    END IF;
  ELSE
    RAISE EXCEPTION 'Access denied. Caller is neither the buyer nor seller on this dispute.';
  END IF;

  -- Insert immutable waiver
  INSERT INTO public.dispute_appeal_waivers (
    dispute_id, waived_by, waiving_party, statement, waived_at
  ) VALUES (
    p_dispute_id, v_caller, v_party, p_statement, now()
  ) RETURNING id INTO v_waiver_id;

  -- Update dispute waiver flag under authorized context
  PERFORM set_config('pullbid.internal_dispute_rpc', 'active', true);

  IF v_party = 'buyer' THEN
    UPDATE public.disputes SET buyer_appeals_waived = true, updated_at = now() WHERE id = p_dispute_id;
  ELSE
    UPDATE public.disputes SET seller_appeals_waived = true, updated_at = now() WHERE id = p_dispute_id;
  END IF;

  PERFORM set_config('pullbid.internal_dispute_rpc', 'inactive', true);

  RETURN v_waiver_id;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_appeal_waiver(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_appeal_waiver(uuid, text) TO authenticated;

-- ----------------------------------------------------------------------------
-- 15. Workflow RPC: Reopen Dispute for Investigation (Admin/Owner)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reopen_dispute_for_investigation(
  p_dispute_id uuid,
  p_reason text,
  p_scope text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller uuid := auth.uid();
  v_dispute public.disputes%ROWTYPE;
  v_role public.app_role;
  v_event_id uuid;
BEGIN
  IF public.has_role(v_caller, 'owner') THEN
    v_role := 'owner';
  ELSIF public.has_role(v_caller, 'admin') THEN
    v_role := 'admin';
  ELSE
    RAISE EXCEPTION 'Access denied. Reopening a dispute requires administrator or owner authority.';
  END IF;

  IF length(btrim(COALESCE(p_reason, ''))) < 20 THEN
    RAISE EXCEPTION 'Reopening reason must be at least 20 characters.';
  END IF;

  IF length(btrim(COALESCE(p_scope, ''))) < 20 THEN
    RAISE EXCEPTION 'Investigation scope must be at least 20 characters.';
  END IF;

  -- Lock parent dispute FOR UPDATE
  SELECT * INTO v_dispute FROM public.disputes WHERE id = p_dispute_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Dispute not found.';
  END IF;

  IF v_dispute.investigation_active THEN
    RAISE EXCEPTION 'Dispute already has an active investigation underway.';
  END IF;

  -- Insert immutable reopening event
  INSERT INTO public.dispute_reopening_events (
    dispute_id, reopened_by, reopened_by_role, reason, scope, payout_relocked, reopened_at
  ) VALUES (
    p_dispute_id, v_caller, v_role, p_reason, p_scope, true, now()
  ) RETURNING id INTO v_event_id;

  -- Update dispute state under authorized context
  PERFORM set_config('pullbid.internal_dispute_rpc', 'active', true);

  UPDATE public.disputes
  SET 
    is_reopened = true,
    investigation_active = true,
    current_reopen_event_id = v_event_id,
    payout_held = true,
    status = 'reopened',
    updated_at = now()
  WHERE id = p_dispute_id;

  -- Relock order payout if linked
  IF v_dispute.order_id IS NOT NULL THEN
    UPDATE public.orders SET payout_held = true WHERE id = v_dispute.order_id;
  END IF;

  PERFORM set_config('pullbid.internal_dispute_rpc', 'inactive', true);

  RETURN v_event_id;
END;
$$;

REVOKE ALL ON FUNCTION public.reopen_dispute_for_investigation(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reopen_dispute_for_investigation(uuid, text, text) TO authenticated;

-- ----------------------------------------------------------------------------
-- 16. Workflow RPC: Complete Reopened Investigation (Dedicated RPC)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.complete_reopened_investigation(
  p_dispute_id uuid,
  p_reopening_id uuid,
  p_findings text,
  p_corrective_action text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller uuid := auth.uid();
  v_dispute public.disputes%ROWTYPE;
  v_reopen_event public.dispute_reopening_events%ROWTYPE;
  v_role public.app_role;
  v_findings_id uuid;
BEGIN
  IF public.has_role(v_caller, 'owner') THEN
    v_role := 'owner';
  ELSIF public.has_role(v_caller, 'admin') THEN
    v_role := 'admin';
  ELSE
    RAISE EXCEPTION 'Access denied. Completing an investigation requires administrator or owner authority.';
  END IF;

  IF length(btrim(COALESCE(p_findings, ''))) < 20 THEN
    RAISE EXCEPTION 'Investigation findings must be at least 20 characters.';
  END IF;

  IF length(btrim(COALESCE(p_corrective_action, ''))) < 10 THEN
    RAISE EXCEPTION 'Corrective action must be at least 10 characters.';
  END IF;

  -- 1. Lock parent dispute FOR UPDATE
  SELECT * INTO v_dispute FROM public.disputes WHERE id = p_dispute_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Dispute not found.';
  END IF;

  IF NOT v_dispute.investigation_active THEN
    RAISE EXCEPTION 'Dispute does not have an active investigation.';
  END IF;

  IF v_dispute.current_reopen_event_id IS DISTINCT FROM p_reopening_id THEN
    RAISE EXCEPTION 'Provided reopening_id does not match the active reopening event on this dispute.';
  END IF;

  -- 2. Lock reopening event row FOR UPDATE
  SELECT * INTO v_reopen_event 
  FROM public.dispute_reopening_events 
  WHERE id = p_reopening_id AND dispute_id = p_dispute_id 
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Reopening event record not found for this dispute.';
  END IF;

  -- 3. Verify that investigation completion occurs ONLY ONCE for this reopening event
  IF EXISTS (SELECT 1 FROM public.dispute_investigation_findings WHERE reopening_id = p_reopening_id) THEN
    RAISE EXCEPTION 'Investigation findings have already been completed and recorded for this reopening event.';
  END IF;

  -- 4. Insert immutable investigation findings record
  INSERT INTO public.dispute_investigation_findings (
    dispute_id, reopening_id, investigator_id, investigator_role, findings, corrective_action, completed_at
  ) VALUES (
    p_dispute_id, p_reopening_id, v_caller, v_role, p_findings, p_corrective_action, now()
  ) RETURNING id INTO v_findings_id;

  -- 5. Update dispute investigation flags under internal context
  PERFORM set_config('pullbid.internal_dispute_rpc', 'active', true);

  UPDATE public.disputes
  SET 
    investigation_active = false,
    investigation_completed_at = now(),
    updated_at = now()
  WHERE id = p_dispute_id;

  PERFORM set_config('pullbid.internal_dispute_rpc', 'inactive', true);

  RETURN v_findings_id;
END;
$$;

REVOKE ALL ON FUNCTION public.complete_reopened_investigation(uuid, uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_reopened_investigation(uuid, uuid, text, text) TO authenticated;

-- ----------------------------------------------------------------------------
-- 17. Workflow RPC: Formal Dispute Closure & Payout Reconciliation
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.close_dispute_formal(
  p_dispute_id uuid,
  p_closure_reason text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller uuid := auth.uid();
  v_dispute public.disputes%ROWTYPE;
  v_role public.app_role;
  v_closure_id uuid;
  v_buyer_done boolean;
  v_seller_done boolean;
  v_other_active_disputes integer := 0;
  v_order_payout_released boolean := false;
BEGIN
  IF public.has_role(v_caller, 'owner') THEN
    v_role := 'owner';
  ELSIF public.has_role(v_caller, 'admin') THEN
    v_role := 'admin';
  ELSE
    RAISE EXCEPTION 'Access denied. Dispute closure requires administrator or owner authority.';
  END IF;

  IF length(btrim(COALESCE(p_closure_reason, ''))) < 10 THEN
    RAISE EXCEPTION 'Closure reason must be at least 10 characters.';
  END IF;

  -- 1. Lock parent dispute FOR UPDATE
  SELECT * INTO v_dispute FROM public.disputes WHERE id = p_dispute_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Dispute not found.';
  END IF;

  -- Duplicate-closure protection
  IF v_dispute.status = 'closed' AND v_dispute.closure_event_id IS NOT NULL AND NOT v_dispute.is_reopened THEN
    RAISE EXCEPTION 'Dispute is already formally closed.';
  END IF;

  -- Rule: Closure cannot occur while an investigation is active
  IF v_dispute.investigation_active THEN
    RAISE EXCEPTION 'Cannot close dispute while an investigation is active. Complete investigation findings first.';
  END IF;

  -- Rule: If reopened, verify that investigation findings record exists
  IF v_dispute.is_reopened THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.dispute_investigation_findings 
      WHERE reopening_id = v_dispute.current_reopen_event_id
    ) THEN
      RAISE EXCEPTION 'Cannot formally close reopened dispute: Verified investigation findings record does not exist.';
    END IF;
  END IF;

  -- Verify initial decision was recorded
  IF NOT v_dispute.initial_decision_recorded THEN
    RAISE EXCEPTION 'Cannot close dispute before the initial decision is recorded.';
  END IF;

  -- Check all submitted appeals are resolved (terminal)
  IF EXISTS (
    SELECT 1 FROM public.dispute_appeals 
    WHERE dispute_id = p_dispute_id AND status NOT IN ('decided', 'dismissed')
  ) THEN
    RAISE EXCEPTION 'Cannot close dispute while pending appeals remain undecided.';
  END IF;

  -- Check both parties have exhausted 3 appeals or signed a waiver
  v_buyer_done := (v_dispute.buyer_appeal_count >= 3 OR v_dispute.buyer_appeals_waived);
  v_seller_done := (v_dispute.seller_appeal_count >= 3 OR v_dispute.seller_appeals_waived);

  IF NOT (v_buyer_done AND v_seller_done) THEN
    RAISE EXCEPTION 'Cannot close dispute: Both buyer and seller must have exhausted all 3 appeals or submitted a voluntary waiver.';
  END IF;

  -- Check other active disputes on linked order (serialize on order)
  IF v_dispute.order_id IS NOT NULL THEN
    PERFORM id FROM public.orders WHERE id = v_dispute.order_id FOR UPDATE;

    SELECT count(*) INTO v_other_active_disputes
    FROM public.disputes
    WHERE order_id = v_dispute.order_id
      AND id <> p_dispute_id
      AND (status NOT IN ('closed', 'dismissed') OR closed_at IS NULL);
  END IF;

  -- Insert fresh immutable closure event
  INSERT INTO public.dispute_closure_events (
    dispute_id, closed_by, closer_role, closure_reason,
    buyer_appeals_exhausted, seller_appeals_exhausted,
    buyer_waived, seller_waived, payout_released, order_payout_released
  ) VALUES (
    p_dispute_id, v_caller, v_role, p_closure_reason,
    (v_dispute.buyer_appeal_count >= 3), (v_dispute.seller_appeal_count >= 3),
    v_dispute.buyer_appeals_waived, v_dispute.seller_appeals_waived,
    true, (v_dispute.order_id IS NOT NULL AND v_other_active_disputes = 0)
  ) RETURNING id INTO v_closure_id;

  -- Update dispute state under authorized context: STAMP closed_at TIMESTAMPTZ FIRST
  PERFORM set_config('pullbid.internal_dispute_rpc', 'active', true);

  UPDATE public.disputes
  SET 
    status = 'closed',
    closed_at = now(),
    closure_event_id = v_closure_id,
    is_reopened = false,
    investigation_active = false,
    payout_held = false,
    updated_at = now()
  WHERE id = p_dispute_id;

  PERFORM set_config('pullbid.internal_dispute_rpc', 'inactive', true);

  -- Payout Release: ONLY AFTER updating dispute to closed/closed_at, release order payout if no active disputes remain
  IF v_dispute.order_id IS NOT NULL AND v_other_active_disputes = 0 THEN
    UPDATE public.orders SET payout_held = false WHERE id = v_dispute.order_id;
    v_order_payout_released := true;
  END IF;

  RETURN v_closure_id;
END;
$$;

REVOKE ALL ON FUNCTION public.close_dispute_formal(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.close_dispute_formal(uuid, text) TO authenticated;

-- ----------------------------------------------------------------------------
-- 18. Explicit Replacement of V5 Order Payout Protection Trigger
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.orders_protect_payout_release()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_active_disputes integer;
BEGIN
  IF OLD.payout_held = true AND NEW.payout_held = false THEN
    SELECT count(*) INTO v_active_disputes
    FROM public.disputes
    WHERE order_id = NEW.id
      AND (status NOT IN ('closed', 'dismissed') OR closed_at IS NULL);

    IF v_active_disputes > 0 THEN
      RAISE EXCEPTION 'Order payout cannot be released while % dispute(s) remain open or unresolved on order %.', v_active_disputes, NEW.id;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_orders_payout_held_protection ON public.orders;
CREATE TRIGGER trg_orders_payout_held_protection
BEFORE UPDATE OF payout_held ON public.orders
FOR EACH ROW EXECUTE FUNCTION public.orders_protect_payout_release();

-- ----------------------------------------------------------------------------
-- 19. Security Views, RLS Policies & Explicit Permissions
-- ----------------------------------------------------------------------------

-- Enable RLS on all Phase 2 tables
ALTER TABLE public.disputes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dispute_initial_decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dispute_appeals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dispute_appeal_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dispute_appeal_decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dispute_appeal_waivers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dispute_reopening_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dispute_investigation_findings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dispute_closure_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dispute_internal_notes ENABLE ROW LEVEL SECURITY;

-- 1. public.disputes RLS
DROP POLICY IF EXISTS p_disputes_select ON public.disputes;
CREATE POLICY p_disputes_select ON public.disputes
FOR SELECT TO authenticated
USING (
  public.has_role(auth.uid(), 'admin') OR 
  public.has_role(auth.uid(), 'owner') OR
  buyer_id = auth.uid() OR 
  seller_id = auth.uid()
);

-- 2. public.dispute_initial_decisions RLS
DROP POLICY IF EXISTS p_decisions_select ON public.dispute_initial_decisions;
CREATE POLICY p_decisions_select ON public.dispute_initial_decisions
FOR SELECT TO authenticated
USING (
  public.has_role(auth.uid(), 'admin') OR 
  public.has_role(auth.uid(), 'owner') OR
  EXISTS (
    SELECT 1 FROM public.disputes d 
    WHERE d.id = dispute_id AND (d.buyer_id = auth.uid() OR d.seller_id = auth.uid())
  )
);

-- 3. public.dispute_appeals RLS (Appellant sees own appeals; Staff sees all)
DROP POLICY IF EXISTS p_appeals_select ON public.dispute_appeals;
CREATE POLICY p_appeals_select ON public.dispute_appeals
FOR SELECT TO authenticated
USING (
  public.has_role(auth.uid(), 'admin') OR 
  public.has_role(auth.uid(), 'owner') OR
  appellant_id = auth.uid()
);

-- 4. public.dispute_appeal_assignments RLS (Staff-only audit)
DROP POLICY IF EXISTS p_assignments_select ON public.dispute_appeal_assignments;
CREATE POLICY p_assignments_select ON public.dispute_appeal_assignments
FOR SELECT TO authenticated
USING (
  public.has_role(auth.uid(), 'admin') OR 
  public.has_role(auth.uid(), 'owner')
);

-- 5. public.dispute_appeal_decisions RLS (Appellant + Staff)
DROP POLICY IF EXISTS p_appeal_decisions_select ON public.dispute_appeal_decisions;
CREATE POLICY p_appeal_decisions_select ON public.dispute_appeal_decisions
FOR SELECT TO authenticated
USING (
  public.has_role(auth.uid(), 'admin') OR 
  public.has_role(auth.uid(), 'owner') OR
  EXISTS (
    SELECT 1 FROM public.dispute_appeals a
    WHERE a.id = appeal_id AND a.appellant_id = auth.uid()
  )
);

-- 6. public.dispute_appeal_waivers RLS (Waiving party + Staff)
DROP POLICY IF EXISTS p_waivers_select ON public.dispute_appeal_waivers;
CREATE POLICY p_waivers_select ON public.dispute_appeal_waivers
FOR SELECT TO authenticated
USING (
  public.has_role(auth.uid(), 'admin') OR 
  public.has_role(auth.uid(), 'owner') OR
  waived_by = auth.uid()
);

-- 7. public.dispute_reopening_events RLS (Participants + Staff)
DROP POLICY IF EXISTS p_reopenings_select ON public.dispute_reopening_events;
CREATE POLICY p_reopenings_select ON public.dispute_reopening_events
FOR SELECT TO authenticated
USING (
  public.has_role(auth.uid(), 'admin') OR 
  public.has_role(auth.uid(), 'owner') OR
  EXISTS (
    SELECT 1 FROM public.disputes d 
    WHERE d.id = dispute_id AND (d.buyer_id = auth.uid() OR d.seller_id = auth.uid())
  )
);

-- 8. public.dispute_investigation_findings RLS (Staff-only audit)
DROP POLICY IF EXISTS p_findings_select ON public.dispute_investigation_findings;
CREATE POLICY p_findings_select ON public.dispute_investigation_findings
FOR SELECT TO authenticated
USING (
  public.has_role(auth.uid(), 'admin') OR 
  public.has_role(auth.uid(), 'owner')
);

-- 9. public.dispute_closure_events RLS (Participants + Staff)
DROP POLICY IF EXISTS p_closures_select ON public.dispute_closure_events;
CREATE POLICY p_closures_select ON public.dispute_closure_events
FOR SELECT TO authenticated
USING (
  public.has_role(auth.uid(), 'admin') OR 
  public.has_role(auth.uid(), 'owner') OR
  EXISTS (
    SELECT 1 FROM public.disputes d 
    WHERE d.id = dispute_id AND (d.buyer_id = auth.uid() OR d.seller_id = auth.uid())
  )
);

-- V7 targeted correction: remove legacy write policies and inherited table/column writes.
-- Retain only explicit V7 SELECT policies: permissive legacy policies otherwise
-- remain OR-combined and can disclose staff findings or the other party's appeal.
-- The explicit V7 staff-note INSERT policy is recreated below.
DO $access$
DECLARE t record; pol record; c record;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public'
    AND (tablename = 'disputes' OR tablename LIKE 'dispute\_%' ESCAPE '\')
  LOOP
    FOR pol IN SELECT policyname FROM pg_policies WHERE schemaname = 'public'
      AND tablename = t.tablename AND (cmd IN ('INSERT', 'UPDATE', 'DELETE', 'ALL')
        OR policyname NOT IN ('p_disputes_select', 'p_decisions_select',
          'p_appeals_select', 'p_assignments_select', 'p_appeal_decisions_select',
          'p_waivers_select', 'p_reopenings_select', 'p_findings_select', 'p_closures_select'))
    LOOP
      EXECUTE format('DROP POLICY %I ON public.%I', pol.policyname, t.tablename);
    END LOOP;
    EXECUTE format('REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.%I FROM PUBLIC, anon, authenticated', t.tablename);
    FOR c IN SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = t.tablename
    LOOP
      EXECUTE format('REVOKE INSERT (%I), UPDATE (%I), REFERENCES (%I) ON public.%I FROM PUBLIC, anon, authenticated',
        c.column_name, c.column_name, c.column_name, t.tablename);
    END LOOP;
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t.tablename);
  END LOOP;
END $access$;

-- 10. public.dispute_internal_notes RLS: Strictly staff-only, never customer visible
DROP POLICY IF EXISTS p_notes_staff_select ON public.dispute_internal_notes;
CREATE POLICY p_notes_staff_select ON public.dispute_internal_notes
FOR SELECT TO authenticated
USING (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'owner'));

DROP POLICY IF EXISTS p_notes_staff_insert ON public.dispute_internal_notes;
-- Staff note creation remains trusted server-workflow-only; direct clients cannot
-- forge author roles, timestamps, or historical attribution flags.

-- Explicit permissions: authenticated SELECT and narrow initial-filing columns only.
REVOKE ALL ON public.disputes FROM PUBLIC, anon;
GRANT SELECT ON public.disputes TO authenticated;
GRANT INSERT (reporter_id, reporter_username, reported_user_id, order_id, reason, description, status)
  ON public.disputes TO authenticated;
CREATE POLICY p_disputes_initial_filing ON public.disputes FOR INSERT TO authenticated
WITH CHECK (reporter_id = auth.uid() AND status = 'open' AND
  (order_id IS NULL OR EXISTS (SELECT 1 FROM public.orders o WHERE o.id = order_id
    AND (o.buyer_id = auth.uid() OR o.seller_id = auth.uid()))));

REVOKE ALL ON public.dispute_initial_decisions FROM PUBLIC, anon;
GRANT SELECT ON public.dispute_initial_decisions TO authenticated;

REVOKE ALL ON public.dispute_appeals FROM PUBLIC, anon;
GRANT SELECT ON public.dispute_appeals TO authenticated;

REVOKE ALL ON public.dispute_appeal_assignments FROM PUBLIC, anon;
GRANT SELECT ON public.dispute_appeal_assignments TO authenticated;

REVOKE ALL ON public.dispute_appeal_decisions FROM PUBLIC, anon;
GRANT SELECT ON public.dispute_appeal_decisions TO authenticated;

REVOKE ALL ON public.dispute_appeal_waivers FROM PUBLIC, anon;
GRANT SELECT ON public.dispute_appeal_waivers TO authenticated;

REVOKE ALL ON public.dispute_reopening_events FROM PUBLIC, anon;
GRANT SELECT ON public.dispute_reopening_events TO authenticated;

REVOKE ALL ON public.dispute_investigation_findings FROM PUBLIC, anon;
GRANT SELECT ON public.dispute_investigation_findings TO authenticated;

REVOKE ALL ON public.dispute_closure_events FROM PUBLIC, anon;
GRANT SELECT ON public.dispute_closure_events TO authenticated;

REVOKE ALL ON public.dispute_internal_notes FROM PUBLIC, anon;
GRANT SELECT ON public.dispute_internal_notes TO authenticated;

-- Customer View: Security Invoker on
-- The V5 view has a different column shape. Recreate without CASCADE so dependent
-- objects block the upgrade instead of being silently removed; history tables stay intact.
DROP VIEW IF EXISTS public.dispute_customer_decisions_view;
CREATE OR REPLACE VIEW public.dispute_customer_decisions_view
WITH (security_invoker = on)
AS
SELECT 
  d.id AS dispute_id,
  d.order_id,
  d.status AS dispute_status,
  d.initial_decision_recorded,
  id.outcome AS initial_outcome,
  id.summary AS initial_summary,
  id.awarded_amount_cents AS initial_awarded_cents,
  id.requires_return AS initial_requires_return,
  id.decided_at AS initial_decided_at,
  ce.closure_reason,
  ce.closed_at AS formally_closed_at
FROM public.disputes d
LEFT JOIN public.dispute_initial_decisions id ON id.dispute_id = d.id
LEFT JOIN public.dispute_closure_events ce ON ce.id = d.closure_event_id
WHERE d.buyer_id = auth.uid() OR d.seller_id = auth.uid();

REVOKE ALL ON public.dispute_customer_decisions_view FROM PUBLIC, anon;
GRANT SELECT ON public.dispute_customer_decisions_view TO authenticated;

-- Staff Summary View: Security Invoker on
DROP VIEW IF EXISTS public.dispute_staff_summary_view;
CREATE OR REPLACE VIEW public.dispute_staff_summary_view
WITH (security_invoker = on)
AS
SELECT 
  d.id AS dispute_id,
  d.order_id,
  d.buyer_id,
  d.seller_id,
  d.status,
  d.buyer_appeal_count,
  d.seller_appeal_count,
  d.buyer_appeals_waived,
  d.seller_appeals_waived,
  d.investigation_active,
  d.payout_held,
  d.requires_manual_reconciliation,
  d.created_at,
  d.updated_at
FROM public.disputes d
WHERE public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'owner');

REVOKE ALL ON public.dispute_staff_summary_view FROM PUBLIC, anon;
GRANT SELECT ON public.dispute_staff_summary_view TO authenticated;


-- ===== Part C: Main app compatibility (new; keeps V7 protections) =====
-- C1. Pre-existing Main defect: track_dispute_audit passed CASE (text) values to
--     log_account_event(..., audit_event_type, ..., audit_severity, ...), so every
--     lifecycle_status change failed. Same logic, explicit enum casts.
CREATE OR REPLACE FUNCTION public.track_dispute_audit()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.log_account_event(
      COALESCE(NEW.reported_user_id, NEW.reporter_id), 'dispute_opened'::public.audit_event_type,
      'Dispute opened: ' || NEW.reason, 'high'::public.audit_severity,
      jsonb_build_object('reason', NEW.reason, 'status', NEW.status),
      NEW.reporter_id, NEW.order_id, NEW.stream_id, NULL::text, NEW.id);
  ELSIF TG_OP = 'UPDATE' AND NEW.lifecycle_status IS DISTINCT FROM OLD.lifecycle_status THEN
    PERFORM public.log_account_event(
      COALESCE(NEW.reported_user_id, NEW.reporter_id),
      (CASE WHEN NEW.lifecycle_status IN ('resolved_refund','resolved_rebook','resolved_partial') THEN 'dispute_resolved'
            WHEN NEW.lifecycle_status = 'escalated' THEN 'dispute_escalated'
            ELSE 'dispute_status_changed' END)::public.audit_event_type,
      'Dispute lifecycle: ' || OLD.lifecycle_status || ' → ' || NEW.lifecycle_status,
      (CASE WHEN NEW.lifecycle_status = 'escalated' THEN 'high' ELSE 'medium' END)::public.audit_severity,
      jsonb_build_object('old', OLD.lifecycle_status, 'new', NEW.lifecycle_status),
      auth.uid(), NEW.order_id, NEW.stream_id, NULL::text, NEW.id);
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.track_dispute_audit() FROM PUBLIC, anon, authenticated;

-- C2. Stripe sync metadata (additive, nullable)
ALTER TABLE public.disputes
  ADD COLUMN IF NOT EXISTS stripe_status text,
  ADD COLUMN IF NOT EXISTS stripe_last_event_id text,
  ADD COLUMN IF NOT EXISTS stripe_last_event_at timestamptz;

-- C3. Participants are derived from the order at filing time, never from the client.
CREATE OR REPLACE FUNCTION public.disputes_derive_participants()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE o record;
BEGIN
  IF NEW.order_id IS NOT NULL THEN
    SELECT buyer_id, seller_id INTO o FROM public.orders WHERE id = NEW.order_id;
    IF FOUND THEN
      NEW.buyer_id := o.buyer_id;
      NEW.seller_id := o.seller_id;
      NEW.reported_user_id := CASE WHEN NEW.reporter_id = o.seller_id THEN o.buyer_id ELSE o.seller_id END;
      NEW.requires_manual_reconciliation := false;
      RETURN NEW;
    END IF;
  END IF;
  NEW.buyer_id := NULL; NEW.seller_id := NULL;
  NEW.requires_manual_reconciliation := true;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.disputes_derive_participants() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_disputes_derive_participants ON public.disputes;
CREATE TRIGGER trg_disputes_derive_participants BEFORE INSERT ON public.disputes
FOR EACH ROW EXECUTE FUNCTION public.disputes_derive_participants();

-- The filer keeps read access to their own filing (legacy "Reporter views own disputes" behaviour).
DROP POLICY IF EXISTS p_disputes_select_reporter ON public.disputes;
CREATE POLICY p_disputes_select_reporter ON public.disputes FOR SELECT TO authenticated
USING (reporter_id = auth.uid());

-- C4. Messages and evidence lists are append-only for every caller.
CREATE OR REPLACE FUNCTION public.disputes_append_only_history()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE n int;
BEGIN
  n := jsonb_array_length(COALESCE(OLD.messages, '[]'::jsonb));
  IF jsonb_array_length(COALESCE(NEW.messages, '[]'::jsonb)) < n OR
     COALESCE((SELECT jsonb_agg(e ORDER BY i) FROM jsonb_array_elements(COALESCE(NEW.messages,'[]'::jsonb)) WITH ORDINALITY t(e,i) WHERE i <= n), '[]'::jsonb)
       IS DISTINCT FROM COALESCE(OLD.messages, '[]'::jsonb) THEN
    RAISE EXCEPTION 'Dispute messages are append-only.' USING ERRCODE = '42501';
  END IF;
  IF COALESCE(array_length(NEW.evidence_urls,1),0) < COALESCE(array_length(OLD.evidence_urls,1),0) OR
     COALESCE(NEW.evidence_urls[1:COALESCE(array_length(OLD.evidence_urls,1),0)], '{}') IS DISTINCT FROM COALESCE(OLD.evidence_urls, '{}') THEN
    RAISE EXCEPTION 'Dispute evidence is append-only.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.disputes_append_only_history() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_disputes_append_only_history ON public.disputes;
CREATE TRIGGER trg_disputes_append_only_history BEFORE UPDATE OF messages, evidence_urls ON public.disputes
FOR EACH ROW EXECUTE FUNCTION public.disputes_append_only_history();

-- Shared helper: caller relationship to a dispute (no caller-supplied identity).
CREATE OR REPLACE FUNCTION public.dispute_caller_role(p_dispute public.disputes)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT CASE
    WHEN auth.uid() IS NULL THEN NULL
    WHEN public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'owner') THEN 'admin'
    WHEN auth.uid() = p_dispute.buyer_id OR (p_dispute.buyer_id IS NULL AND auth.uid() = p_dispute.reporter_id) THEN 'reporter'
    WHEN auth.uid() = p_dispute.seller_id OR (p_dispute.seller_id IS NULL AND auth.uid() = p_dispute.reported_user_id) THEN 'reported'
    WHEN auth.uid() = p_dispute.reporter_id THEN 'reporter'
    ELSE NULL END
$$;
REVOKE ALL ON FUNCTION public.dispute_caller_role(public.disputes) FROM PUBLIC, anon, authenticated;

-- C5. Dispute chat (same signature the app already calls; _username is ignored).
CREATE OR REPLACE FUNCTION public.append_dispute_message(_dispute_id uuid, _body text, _username text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE d public.disputes%ROWTYPE; v_role text; v_name text; v_body text := btrim(COALESCE(_body,''));
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated' USING ERRCODE='42501'; END IF;
  IF length(v_body) = 0 THEN RAISE EXCEPTION 'Message body required'; END IF;
  IF length(v_body) > 2000 THEN RAISE EXCEPTION 'Message too long'; END IF;
  SELECT * INTO d FROM public.disputes WHERE id = _dispute_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Dispute not found'; END IF;
  v_role := public.dispute_caller_role(d);
  IF v_role IS NULL THEN RAISE EXCEPTION 'Not allowed' USING ERRCODE='42501'; END IF;
  IF d.status IN ('closed','dismissed','resolved','rejected') OR (d.closed_at IS NOT NULL AND NOT d.is_reopened) THEN
    RAISE EXCEPTION 'This dispute is closed.';
  END IF;
  SELECT COALESCE(NULLIF(btrim(username),''),'user') INTO v_name FROM public.profiles WHERE id = auth.uid();
  UPDATE public.disputes
     SET messages = COALESCE(messages,'[]'::jsonb) || jsonb_build_array(jsonb_build_object(
           'user_id', auth.uid(), 'username', COALESCE(v_name,'user'), 'role', v_role, 'body', v_body, 'at', now())),
         updated_at = now()
   WHERE id = _dispute_id;
END $$;
REVOKE ALL ON FUNCTION public.append_dispute_message(uuid,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.append_dispute_message(uuid,text,text) TO authenticated;

-- C6. Evidence attachment for an object the caller uploaded to the private bucket.
CREATE OR REPLACE FUNCTION public.attach_dispute_evidence(p_dispute_id uuid, p_object_path text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, storage, pg_temp AS $$
DECLARE d public.disputes%ROWTYPE; v_uid uuid := auth.uid(); v_role text;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Not authenticated' USING ERRCODE='42501'; END IF;
  SELECT * INTO d FROM public.disputes WHERE id = p_dispute_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Dispute not found'; END IF;
  v_role := public.dispute_caller_role(d);
  IF v_role IS NULL THEN RAISE EXCEPTION 'Not allowed' USING ERRCODE='42501'; END IF;
  IF d.status IN ('closed','dismissed','resolved','rejected') OR (d.closed_at IS NOT NULL AND NOT d.is_reopened) THEN
    RAISE EXCEPTION 'This dispute is closed.';
  END IF;
  IF p_object_path IS NULL OR p_object_path !~ ('^' || v_uid::text || '/' || p_dispute_id::text || '/[A-Za-z0-9._-]{1,200}$') THEN
    RAISE EXCEPTION 'Evidence path is not scoped to this caller and dispute.' USING ERRCODE='42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'dispute-evidence' AND o.name = p_object_path
                 AND (o.owner = v_uid OR o.owner_id = v_uid::text)) THEN
    RAISE EXCEPTION 'Uploaded evidence object not found for this caller.' USING ERRCODE='42501';
  END IF;
  IF p_object_path = ANY(COALESCE(d.evidence_urls,'{}')) THEN RETURN; END IF;
  IF COALESCE(array_length(d.evidence_urls,1),0) >= 30 THEN RAISE EXCEPTION 'Evidence limit reached.'; END IF;
  UPDATE public.disputes SET evidence_urls = COALESCE(evidence_urls,'{}') || p_object_path, updated_at = now()
   WHERE id = p_dispute_id;
  PERFORM public.log_account_event(COALESCE(d.reported_user_id, d.reporter_id), 'evidence_uploaded'::public.audit_event_type,
    'Dispute evidence attached', 'info'::public.audit_severity, jsonb_build_object('path', p_object_path, 'party', v_role),
    v_uid, d.order_id, d.stream_id, NULL::text, d.id);
END $$;
REVOKE ALL ON FUNCTION public.attach_dispute_evidence(uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.attach_dispute_evidence(uuid,text) TO authenticated;

-- C7. Staff review-stage labels. Labels never change status, appeals, closure or payouts.
--     Resolution labels require a recorded initial decision whose outcome matches.
CREATE OR REPLACE FUNCTION public.set_dispute_review_stage(p_dispute_id uuid, p_stage text, p_note text DEFAULT NULL, p_rebook_order_id uuid DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE d public.disputes%ROWTYPE; v_uid uuid := auth.uid(); v_staff_role public.app_role; v_outcome text;
BEGIN
  IF public.has_role(v_uid,'admin') THEN v_staff_role := 'admin';
  ELSIF public.has_role(v_uid,'owner') THEN v_staff_role := 'owner';
  ELSIF public.has_role(v_uid,'moderator') THEN v_staff_role := 'moderator';
  ELSE RAISE EXCEPTION 'Review stage changes require staff authority.' USING ERRCODE='42501'; END IF;
  IF p_stage NOT IN ('evidence_pending','under_review','escalated','resolved_refund','resolved_rebook','resolved_partial','rejected') THEN
    RAISE EXCEPTION 'Unsupported review stage %', p_stage;
  END IF;
  SELECT * INTO d FROM public.disputes WHERE id = p_dispute_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Dispute not found'; END IF;
  IF d.status IN ('closed','dismissed') AND NOT d.investigation_active THEN
    RAISE EXCEPTION 'Closed disputes must be reopened through the investigation workflow.';
  END IF;
  IF p_stage IN ('resolved_refund','resolved_rebook','resolved_partial','rejected') THEN
    IF v_staff_role = 'moderator' THEN RAISE EXCEPTION 'Resolution labels require an administrator.' USING ERRCODE='42501'; END IF;
    SELECT outcome INTO v_outcome FROM public.dispute_initial_decisions WHERE dispute_id = p_dispute_id ORDER BY decided_at DESC LIMIT 1;
    IF v_outcome IS NULL THEN RAISE EXCEPTION 'Record the initial decision before labelling a resolution.'; END IF;
    IF NOT ((p_stage = 'resolved_refund' AND v_outcome IN ('buyer_favored','no_fault_refund'))
         OR (p_stage = 'resolved_rebook' AND v_outcome = 'buyer_favored')
         OR (p_stage = 'resolved_partial' AND v_outcome = 'split')
         OR (p_stage = 'rejected' AND v_outcome IN ('seller_favored','dismissed'))) THEN
      RAISE EXCEPTION 'Stage % does not match the recorded initial decision (%).', p_stage, v_outcome;
    END IF;
  END IF;
  IF p_rebook_order_id IS NOT NULL AND p_stage <> 'resolved_rebook' THEN RAISE EXCEPTION 'Rebook order only applies to resolved_rebook.'; END IF;
  UPDATE public.disputes SET
    lifecycle_status = p_stage::public.dispute_lifecycle,
    escalated_at = CASE WHEN p_stage = 'escalated' THEN now() ELSE escalated_at END,
    escalated_by = CASE WHEN p_stage = 'escalated' THEN v_uid ELSE escalated_by END,
    -- reconciliation_notes is participant-readable; staff notes stay only in
    -- dispute_internal_notes and must never change any public.disputes column.
    rebook_order_id = COALESCE(p_rebook_order_id, rebook_order_id),
    updated_at = now()
  WHERE id = p_dispute_id;
  INSERT INTO public.dispute_internal_notes(dispute_id, author_id, author_role, note)
  VALUES (p_dispute_id, v_uid, v_staff_role, 'Review stage set to ' || p_stage || COALESCE(': ' || NULLIF(btrim(p_note),''), ''));
END $$;
REVOKE ALL ON FUNCTION public.set_dispute_review_stage(uuid,text,text,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_dispute_review_stage(uuid,text,text,uuid) TO authenticated;

-- C8. Stripe dispute sync (service-only). Signature verification stays in the webhook;
--     this never changes status, decisions, appeals, closure, reopen or payout state.
CREATE OR REPLACE FUNCTION public.sync_stripe_dispute(p_stripe_dispute_id text, p_event_id text, p_event_created timestamptz,
  p_stripe_status text, p_charge_id text, p_amount_cents integer, p_order_id uuid, p_reason text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_id uuid; v_last timestamptz; o record;
BEGIN
  IF p_stripe_dispute_id IS NULL OR p_stripe_dispute_id !~ '^(dp|du)_[A-Za-z0-9]+$' THEN RAISE EXCEPTION 'Invalid Stripe dispute id'; END IF;
  IF p_event_id IS NULL OR p_event_id !~ '^evt_[A-Za-z0-9]+$' THEN RAISE EXCEPTION 'Invalid Stripe event id'; END IF;
  SELECT id, stripe_last_event_at INTO v_id, v_last FROM public.disputes WHERE stripe_dispute_id = p_stripe_dispute_id FOR UPDATE;
  IF FOUND THEN
    IF v_last IS NOT NULL AND p_event_created <= v_last THEN RETURN v_id; END IF; -- replay or out-of-order
    UPDATE public.disputes SET stripe_status = p_stripe_status, stripe_charge_id = COALESCE(p_charge_id, stripe_charge_id),
      amount_cents = COALESCE(p_amount_cents, amount_cents), stripe_last_event_id = p_event_id,
      stripe_last_event_at = p_event_created, updated_at = now()
    WHERE id = v_id;
    RETURN v_id;
  END IF;
  IF p_order_id IS NULL THEN RETURN NULL; END IF;
  SELECT id, buyer_id, seller_id INTO o FROM public.orders WHERE id = p_order_id;
  IF NOT FOUND THEN RETURN NULL; END IF;
  INSERT INTO public.disputes(stripe_dispute_id, stripe_charge_id, amount_cents, order_id, reporter_id, reporter_username,
    reported_user_id, reason, description, status, stripe_status, stripe_last_event_id, stripe_last_event_at)
  VALUES (p_stripe_dispute_id, p_charge_id, p_amount_cents, o.id, o.buyer_id,
    COALESCE((SELECT username FROM public.profiles WHERE id = o.buyer_id), 'stripe'), o.seller_id,
    'stripe_chargeback:' || COALESCE(left(p_reason,80),'unknown'),
    'Stripe chargeback (' || COALESCE(p_stripe_status,'unknown') || ') for $' || to_char(COALESCE(p_amount_cents,0)/100.0,'FM999999990.00') || '.',
    'open', p_stripe_status, p_event_id, p_event_created)
  ON CONFLICT (stripe_dispute_id) WHERE stripe_dispute_id IS NOT NULL DO NOTHING
  RETURNING id INTO v_id;
  IF v_id IS NULL THEN SELECT id INTO v_id FROM public.disputes WHERE stripe_dispute_id = p_stripe_dispute_id; END IF;
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.sync_stripe_dispute(text,text,timestamptz,text,text,integer,uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sync_stripe_dispute(text,text,timestamptz,text,text,integer,uuid,text) TO service_role;
