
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
