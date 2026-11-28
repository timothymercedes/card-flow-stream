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
