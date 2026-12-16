-- Each side's third appeal goes to the Owner. Once the Owner had decided one side's third appeal, the independence rule
-- refused the Owner for the other side's third appeal, so that appeal could never be decided and the dispute could never
-- be closed. The Owner may now decide both third appeals; every other independence rule is unchanged.
CREATE OR REPLACE FUNCTION public.assign_appeal_reviewer(p_appeal_id uuid, p_reviewer_id uuid, p_assignment_reason text DEFAULT NULL::text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
  ) AND NOT (
    -- The third appeal of EACH side is reserved for the Owner, and there is one Owner: having given the final answer on
    -- the other side's third appeal must not leave this side's third appeal with nobody allowed to decide it.
    v_appeal.appeal_level = 3 AND public.has_role(p_reviewer_id, 'owner'::public.app_role)
    AND NOT EXISTS (
      SELECT 1 FROM public.dispute_appeal_assignments x JOIN public.dispute_appeals pa ON pa.id = x.appeal_id
      WHERE x.dispute_id = v_dispute.id AND x.reviewer_id = p_reviewer_id AND x.appeal_id <> p_appeal_id AND pa.appeal_level <> 3
    )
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
$function$;
