-- Preserve each decision; a buyer may ask staff to review a seller decline. No existing record is removed.
ALTER TABLE public.order_returns ADD COLUMN decision_history jsonb NOT NULL DEFAULT '[]'::jsonb;
CREATE OR REPLACE FUNCTION public.decide_order_return(_id uuid, _decision text, _note text DEFAULT NULL) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _me uuid := auth.uid(); _r public.order_returns; _o public.orders; _staff boolean := false;
BEGIN
  IF _me IS NULL OR _decision NOT IN ('approved','declined') THEN RAISE EXCEPTION 'Choose approve or decline' USING ERRCODE='22023'; END IF;
  SELECT * INTO _r FROM public.order_returns WHERE id=_id FOR UPDATE;
  IF NOT FOUND OR _r.status <> 'requested' THEN RETURN false; END IF;
  SELECT * INTO _o FROM public.orders WHERE id=_r.order_id;
  IF _me <> _r.seller_id THEN
    _staff := true;
    IF NOT _r.staff_requested OR NOT (public.has_role(_me,'admin'::public.app_role) OR public.has_role(_me,'owner'::public.app_role)) THEN
      RAISE EXCEPTION 'The seller decides this return unless it is escalated' USING ERRCODE='42501';
    END IF;
    IF _me IN (_r.buyer_id,_r.seller_id) THEN RAISE EXCEPTION 'A staff member cannot decide a return on an order they bought or sold' USING ERRCODE='42501'; END IF;
    IF NOT public.staff_code_unlocked() THEN RAISE EXCEPTION 'Enter your personal access code first' USING ERRCODE='42501'; END IF;
  END IF;
  IF _decision='declined' AND (_note IS NULL OR length(btrim(_note)) < 3) THEN RAISE EXCEPTION 'Add a short reason for declining' USING ERRCODE='22023'; END IF;
  UPDATE public.order_returns SET status=_decision,decided_at=now(),decided_by=_me,decision_note=NULLIF(btrim(_note),''),decision_history=decision_history || jsonb_build_array(jsonb_build_object('actor',_me,'status',_decision,'note',_note,'at',now())) WHERE id=_id;
  IF _staff THEN
    INSERT INTO public.admin_action_log(admin_id,action,target_table,target_id,subject_user_id,reason,after_state)
    VALUES (_me,'order_return_'||_decision,'order_returns',_id,_r.seller_id,COALESCE(_note,'staff decision'),jsonb_build_object('order_id',_r.order_id,'status',_decision));
  END IF;
  BEGIN PERFORM public.notify_user(_user_id=>_r.buyer_id,_type=>'order',_category=>'orders',_body=>'Your return request was '||_decision||' for "'||left(_o.title,80)||'".',_link=>'/orders'); EXCEPTION WHEN OTHERS THEN NULL; END;
  IF _staff THEN BEGIN PERFORM public.notify_user(_user_id=>_r.seller_id,_type=>'order',_category=>'orders',_body=>'PullBid Live '||_decision||' the return for "'||left(_o.title,80)||'".',_link=>'/store/manage/orders'); EXCEPTION WHEN OTHERS THEN NULL; END; END IF;
  RETURN true;
END $$;

CREATE OR REPLACE FUNCTION public.escalate_order_return(_id uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _me uuid := auth.uid(); _r public.order_returns; _o public.orders;
BEGIN
  IF _me IS NULL THEN RAISE EXCEPTION 'Sign in to ask for help' USING ERRCODE='42501'; END IF;
  SELECT * INTO _r FROM public.order_returns WHERE id=_id FOR UPDATE;
  IF NOT FOUND OR _me NOT IN (_r.buyer_id,_r.seller_id) THEN RAISE EXCEPTION 'Only the buyer or seller can ask for help' USING ERRCODE='42501'; END IF;
  IF _r.status IN ('refunded','cancelled') THEN RETURN false; END IF;
  IF _r.staff_requested THEN RETURN true; END IF;
  UPDATE public.order_returns SET staff_requested=true,staff_requested_at=now(),status=CASE WHEN status='declined' THEN 'requested' ELSE status END WHERE id=_id;
  SELECT * INTO _o FROM public.orders WHERE id=_r.order_id;
  PERFORM public.staff_notify(ARRAY['owner','admin'],'Return help requested for order '||COALESCE(_o.order_number,left(_o.id::text,8))||' "'||left(_o.title,80)||'".','/admin?tab=orders&filter=returns',ARRAY[_me]);
  RETURN true;
END $$;

