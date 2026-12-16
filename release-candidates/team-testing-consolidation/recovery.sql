SET LOCAL check_function_bodies = false;

-- ===== schemas =====

-- ===== 0 new tables =====

-- ===== new columns on existing tables =====

-- ===== functions =====
REVOKE ALL ON FUNCTION accept_message_request(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION admin_list_audit_logs(integer,integer,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION bind_storage_media() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION card_set_checklist(text,integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION chat_group_member_limit() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION claim_security_request(text,integer,integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION decide_listing_review(uuid,boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION guard_case_staff_mutation() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION listing_moderation_publication_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION listing_review_independence_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION listings_require_verified_seller_to_publish() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION live_show_paid_boost_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION live_streams_real_clock() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION live_streams_require_verified_seller() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION message_requests_identity_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION orders_enforce_listing_fulfillment() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION pb_hub_order_gate() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION pb_hub_post_visible(text,uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION pb_hub_public_open() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION pb_hub_set_launch(boolean,boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION pickup_appointment_lapsed(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION pickup_location_proof(double precision,numeric) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION pickup_mutual_find(uuid,uuid,boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION pickup_order_link(uuid,uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION pickup_postpone_appointment(uuid,uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION pickup_ready_early(uuid,uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION pickup_test_database_allowed() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.account_is_deactivated(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.is_tester(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.tester_pair_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.tester_pair_ok(uuid,uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.tester_visible(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.viewer_sees_testers() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION profile_sensitive_staff_code_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION propagate_avatar_change() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public_seller_cards(uuid[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION redeem_beta_invite(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION require_case_staff_unlock() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION safe_exit_codes_ready(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION safe_exit_confirm(uuid,uuid,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION safe_exit_current_appointment(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION safe_exit_due_for(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION safe_exit_meeting_ended(uuid,uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION safe_exit_on_handover() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION safe_exit_open_incident(uuid,uuid,text,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION safe_exit_report(uuid,uuid,text,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION safe_exit_role(uuid,uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION safe_exit_set_code(uuid,uuid,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION safe_exit_staff_act(uuid,uuid,text,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION safe_exit_start(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION safe_exit_state(uuid,uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION safe_exit_tick() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION security_beta_actor_allowed() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION seller_payout_identity_ready(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION smart_scan_complete(uuid,uuid,uuid,text,text,text,text,text,text,text,jsonb,jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION smart_scan_has_verified(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION smart_scan_record_rejection(uuid,uuid,text,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION staff_audit_access() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION tester_account_ids() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION tester_account_set(text,boolean,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION tester_accounts_list() FROM PUBLIC, anon, authenticated;
CREATE OR REPLACE FUNCTION public.admin_apply_buyer_restriction(_user_id uuid, _kind text, _reason text, _cents_limit integer DEFAULT NULL::integer, _expires_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_id uuid;
BEGIN
  IF NOT (has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'owner'::app_role)) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  INSERT INTO public.buyer_restrictions (
    user_id, kind, cents_limit, reason, created_by, expires_at
  ) VALUES (
    _user_id, _kind, _cents_limit, _reason, auth.uid(), _expires_at
  ) RETURNING id INTO v_id;

  RETURN v_id;
END;
$function$;
CREATE OR REPLACE FUNCTION public.admin_assign_role(_target_user uuid, _role app_role)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _caller uuid := auth.uid();
BEGIN
  LOCK TABLE public.user_roles IN SHARE ROW EXCLUSIVE MODE;
  LOCK TABLE public.user_suspensions IN SHARE MODE;
  PERFORM 1 FROM auth.users WHERE id=_caller FOR SHARE;
  IF NOT public.security_actor_active() THEN RAISE EXCEPTION 'Caller is not active'; END IF;
  IF _role='owner' OR EXISTS (SELECT 1 FROM public.user_roles WHERE user_id=_target_user AND role='owner') THEN
    RAISE EXCEPTION 'Cannot modify owner roles';
  END IF;
  IF _target_user = _caller THEN RAISE EXCEPTION 'Staff cannot change their own role'; END IF;
  IF public.has_role(_caller,'owner') THEN NULL;
  ELSIF public.has_role(_caller,'admin') THEN
    IF _role::text IN ('admin','moderator','support') OR public.is_staff_member(_target_user) THEN
      RAISE EXCEPTION 'Only the Owner can change staff roles';
    END IF;
  ELSE RAISE EXCEPTION 'Insufficient permissions'; END IF;
  INSERT INTO public.user_roles(user_id,role) VALUES (_target_user,_role) ON CONFLICT(user_id,role) DO NOTHING;
END;
$function$;
CREATE OR REPLACE FUNCTION public.admin_ban_buyer(_buyer uuid, _notes text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _c uuid := auth.uid();
BEGIN
  IF NOT (public.has_role(_c,'admin') OR public.has_role(_c,'owner')) THEN RAISE EXCEPTION 'Insufficient permissions'; END IF;
  UPDATE public.profiles SET bid_restricted_until = now() + interval '100 years', bid_restricted_reason='Permanent ban' WHERE id=_buyer;
  BEGIN INSERT INTO public.user_suspensions (user_id, reason, active) VALUES (_buyer, COALESCE(_notes,'Banned by admin'), true);
  EXCEPTION WHEN OTHERS THEN NULL; END;
  UPDATE public.buyer_review_queue SET status='banned', resolved_by=_c, resolved_at=now(), resolution_notes=_notes WHERE buyer_id=_buyer AND status='pending';
END $function$;
CREATE OR REPLACE FUNCTION public.admin_clear_buyer_restriction(_restriction_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _target uuid;
BEGIN
  IF NOT (has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'owner'::app_role)) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;
  SELECT user_id INTO _target FROM public.buyer_restrictions WHERE id = _restriction_id;
  IF _target IS NULL THEN RAISE EXCEPTION 'not_found'; END IF;
  IF _target = auth.uid() THEN
    RAISE EXCEPTION 'cannot_clear_own_restriction';
  END IF;
  UPDATE public.buyer_restrictions
     SET active = false, cleared_at = now(), cleared_by = auth.uid()
   WHERE id = _restriction_id;
END;
$function$;
CREATE OR REPLACE FUNCTION public.admin_decide_payout_hold(_actor uuid, _order_id uuid, _decision text, _reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE o public.orders%ROWTYPE; _block text;
BEGIN
  IF NOT (public.has_role(_actor, 'owner') OR public.has_role(_actor, 'admin')) THEN
    RAISE EXCEPTION 'Only the owner or an admin can decide payout holds';
  END IF;
  IF _decision NOT IN ('release','hold') THEN RAISE EXCEPTION 'invalid decision'; END IF;
  IF length(coalesce(trim(_reason),'')) < 3 THEN RAISE EXCEPTION 'A reason is required'; END IF;
  SELECT * INTO o FROM public.orders WHERE id = _order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'order not found'; END IF;

  IF _decision = 'hold' THEN
    UPDATE public.orders SET payout_held = true, payout_hold_reason = 'admin_hold' WHERE id = o.id;
    INSERT INTO public.payout_ledger_events(seller_id, order_id, event, amount_cents, reason, actor_id, details)
    VALUES (o.seller_id, o.id, 'hold_placed', round(COALESCE(o.seller_payout_amount,0)*100)::bigint, _reason, _actor, '{"by":"admin"}');
    RETURN jsonb_build_object('ok', true);
  END IF;

  IF o.carrier_delivered_at IS NULL THEN RAISE EXCEPTION 'Carrier has not confirmed delivery for this order'; END IF;
  IF o.payment_status <> 'paid' OR COALESCE(o.refunded_amount,0) > 0 THEN RAISE EXCEPTION 'Order is not in a payable state'; END IF;
  IF EXISTS (SELECT 1 FROM public.disputes d WHERE d.order_id = o.id AND d.closed_at IS NULL
             AND COALESCE(d.status,'') NOT IN ('closed','dismissed')) THEN
    RAISE EXCEPTION 'Resolve the open dispute before releasing this payout';
  END IF;
  IF o.lost_marked_at IS NOT NULL OR o.shipping_status IN ('lost_package','returned','delivery_failed')
     OR o.insurance_status = 'claim_pending' THEN
    RAISE EXCEPTION 'Close the delivery investigation before releasing this payout';
  END IF;

  UPDATE public.fraud_flags SET resolved_at = now()
   WHERE resolved_at IS NULL AND details->>'order_id' = o.id::text;
  UPDATE public.orders SET payout_held = false, payout_hold_reason = NULL WHERE id = o.id;
  INSERT INTO public.payout_ledger_events(seller_id, order_id, event, amount_cents, reason, actor_id, details)
  VALUES (o.seller_id, o.id, 'hold_released', round(COALESCE(o.seller_payout_amount,0)*100)::bigint, _reason, _actor,
          jsonb_build_object('previous_reason', o.payout_hold_reason));
  _block := public.order_payout_block_reason(o.id);
  RETURN jsonb_build_object('ok', true, 'still_blocked', _block);
END $function$;
CREATE OR REPLACE FUNCTION public.admin_extend_buyer_restriction(_buyer uuid, _days integer, _notes text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _c uuid := auth.uid();
BEGIN
  IF NOT (public.has_role(_c,'admin') OR public.has_role(_c,'owner') OR public.has_role(_c,'moderator')) THEN RAISE EXCEPTION 'Insufficient permissions'; END IF;
  UPDATE public.profiles SET bid_restricted_until = GREATEST(COALESCE(bid_restricted_until, now()), now()) + make_interval(days => GREATEST(1,_days)),
    bid_restricted_reason = COALESCE(bid_restricted_reason, 'Extended by admin') WHERE id=_buyer;
  UPDATE public.buyer_review_queue SET status='extended', resolved_by=_c, resolved_at=now(), resolution_notes=_notes WHERE buyer_id=_buyer AND status='pending';
END $function$;
CREATE OR REPLACE FUNCTION public.admin_force_rearm(_stream_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _caller uuid := auth.uid();
BEGIN
  IF _caller IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF NOT (public.has_role(_caller,'admin') OR public.has_role(_caller,'owner')) THEN
    RAISE EXCEPTION 'Insufficient permissions';
  END IF;
  RETURN public.rearm_next_round(_stream_id);
END;
$function$;
CREATE OR REPLACE FUNCTION public.admin_force_seller_reaccept(_target_user uuid, _reason text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _caller uuid := auth.uid();
BEGIN
  IF _caller IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF NOT (public.has_role(_caller, 'admin') OR public.has_role(_caller, 'owner')) THEN
    RAISE EXCEPTION 'Insufficient permissions';
  END IF;
  UPDATE public.profiles
  SET seller_agreement_review_required = true
  WHERE id = _target_user;

  INSERT INTO public.notifications (user_id, sender_id, type, body, link)
  VALUES (_target_user, _caller, 'seller_agreement_reaccept',
    '⚠️ Please re-accept the Seller / Host Agreement to continue selling or going live.' || COALESCE(' Reason: ' || _reason, ''),
    '/legal/seller-host-agreement');
END;
$function$;
CREATE OR REPLACE FUNCTION public.admin_get_signup_stats()
 RETURNS TABLE(total bigint, last_24h bigint, last_7d bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT
    (SELECT COUNT(*) FROM public.profiles)::bigint AS total,
    (SELECT COUNT(*) FROM public.profiles WHERE created_at > now() - interval '24 hours')::bigint AS last_24h,
    (SELECT COUNT(*) FROM public.profiles WHERE created_at > now() - interval '7 days')::bigint AS last_7d
  WHERE public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'owner');
$function$;
CREATE OR REPLACE FUNCTION public.admin_list_audit_logs(_limit integer DEFAULT 100, _action_filter text DEFAULT NULL::text)
 RETURNS TABLE(id uuid, actor_id uuid, actor_username text, action text, target_type text, target_id uuid, meta jsonb, created_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT id, actor_id, actor_username, action, target_type, target_id, meta, created_at
  FROM public.audit_logs
  WHERE (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'owner'))
    AND (_action_filter IS NULL OR action = _action_filter)
  ORDER BY created_at DESC
  LIMIT GREATEST(1, LEAST(_limit, 500));
$function$;
CREATE OR REPLACE FUNCTION public.admin_list_integrity_alerts(_limit integer DEFAULT 100, _only_unresolved boolean DEFAULT true)
 RETURNS SETOF financial_integrity_alerts
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM _assert_owner();
  RETURN QUERY
    SELECT * FROM financial_integrity_alerts
    WHERE (NOT _only_unresolved OR resolved_at IS NULL)
    ORDER BY created_at DESC
    LIMIT _limit;
END;
$function$;
CREATE OR REPLACE FUNCTION public.admin_list_platform_revenue(_limit integer DEFAULT 100, _offset integer DEFAULT 0, _kind platform_revenue_kind DEFAULT NULL::platform_revenue_kind)
 RETURNS SETOF platform_revenue
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.has_role(auth.uid(), 'owner') THEN
    RAISE EXCEPTION 'forbidden';
  END IF;
  RETURN QUERY
    SELECT * FROM public.platform_revenue
    WHERE _kind IS NULL OR kind = _kind
    ORDER BY created_at DESC
    LIMIT GREATEST(1, LEAST(_limit, 500))
    OFFSET GREATEST(0, _offset);
END $function$;
CREATE OR REPLACE FUNCTION public.admin_list_recent_signups(_limit integer DEFAULT 50)
 RETURNS TABLE(id uuid, username text, avatar_url text, is_seller boolean, seller_status text, created_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT id, username, avatar_url, is_seller, seller_status, created_at
  FROM public.profiles
  WHERE public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'owner')
  ORDER BY created_at DESC
  LIMIT GREATEST(1, LEAST(_limit, 200));
$function$;
CREATE OR REPLACE FUNCTION public.admin_list_seller_badges()
 RETURNS TABLE(seller_id uuid, username text, trusted_active boolean, trusted_eligible boolean, admin_state text, admin_note text, metrics jsonb, evaluated_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'owner')) THEN RAISE EXCEPTION 'Admins only'; END IF;
  RETURN QUERY SELECT s.seller_id, p.username, s.trusted_active, s.trusted_eligible, s.admin_state, s.admin_note, s.metrics, s.evaluated_at
    FROM public.seller_badge_status s LEFT JOIN public.profiles p ON p.id = s.seller_id
    ORDER BY s.trusted_active DESC, (s.metrics->>'delivered')::int DESC NULLS LAST LIMIT 500;
END $function$;
CREATE OR REPLACE FUNCTION public.admin_list_verification_requests(_limit integer DEFAULT 100)
 RETURNS TABLE(id uuid, username text, avatar_url text, verification_status text, verification_requested_at timestamp with time zone, verification_reason text, seller_status text, live_verified boolean, verified_at timestamp with time zone, report_count bigint, created_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT p.id, p.username, p.avatar_url, p.verification_status,
         p.verification_requested_at, p.verification_reason,
         p.seller_status, p.live_verified, p.verified_at,
         COALESCE((SELECT COUNT(*) FROM public.user_reports ur WHERE ur.target_id = p.id AND ur.target_type = 'user'), 0),
         p.created_at
  FROM public.profiles p
  WHERE (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'owner') OR public.has_role(auth.uid(),'moderator'))
    AND p.verification_status IN ('pending','reverify_required')
  ORDER BY p.verification_requested_at DESC NULLS LAST
  LIMIT GREATEST(1, LEAST(_limit, 200));
$function$;
CREATE OR REPLACE FUNCTION public.admin_merge_identities(_actor uuid, _survivor uuid, _victims uuid[], _reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v uuid;
  merged int := 0;
BEGIN
  IF NOT public.has_role(_actor, 'admin') THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;
  IF _survivor IS NULL OR NOT EXISTS (SELECT 1 FROM public.card_identities WHERE id = _survivor) THEN
    RAISE EXCEPTION 'Survivor identity not found';
  END IF;

  FOREACH v IN ARRAY _victims LOOP
    IF v IS NOT NULL AND v <> _survivor
       AND EXISTS (SELECT 1 FROM public.card_identities WHERE id = v) THEN
      PERFORM public._merge_identity_refs(_survivor, v);
      merged := merged + 1;
    END IF;
  END LOOP;

  INSERT INTO public.admin_action_log (admin_id, action, target_table, target_id, after_state, reason)
  VALUES (_actor, 'identity_merge', 'card_identities', _survivor,
          jsonb_build_object('survivor', _survivor, 'victims', _victims, 'merged', merged),
          _reason);

  RETURN jsonb_build_object('survivor', _survivor, 'merged', merged);
END;
$function$;
CREATE OR REPLACE FUNCTION public.admin_override_trust(_user_id uuid, _instant_pct integer, _frozen boolean, _reason text)
 RETURNS seller_trust
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _row public.seller_trust;
BEGIN
  IF NOT (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'owner')) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;
  IF _instant_pct IS NOT NULL AND (_instant_pct < 0 OR _instant_pct > 100) THEN
    RAISE EXCEPTION 'invalid pct';
  END IF;
  PERFORM public.recalc_seller_trust(_user_id);
  UPDATE public.seller_trust
     SET manual_override_pct = _instant_pct,
         frozen = COALESCE(_frozen, frozen),
         updated_at = now()
   WHERE user_id = _user_id
   RETURNING * INTO _row;

  INSERT INTO public.balance_audit_log(user_id, event_type, delta_cents, actor_id, metadata)
  VALUES (_user_id, 'admin_override_trust', 0, auth.uid(),
          jsonb_build_object('instant_pct', _instant_pct, 'frozen', _frozen, 'reason', _reason));
  RETURN _row;
END $function$;
CREATE OR REPLACE FUNCTION public.admin_personal_sales_summary(_since timestamp with time zone DEFAULT NULL::timestamp with time zone, _until timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS TABLE(order_count bigint, gross_sales_cents bigint, commission_paid_cents bigint, net_payout_cents bigint, refunded_cents bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _uid uuid := auth.uid();
BEGIN
  PERFORM _assert_owner();
  RETURN QUERY
  SELECT COUNT(*)::bigint,
         COALESCE(SUM((o.amount * 100)::bigint), 0)::bigint,
         COALESCE(SUM((COALESCE(o.commission_amount, 0) * 100)::bigint), 0)::bigint,
         COALESCE(SUM((COALESCE(o.seller_payout_amount, 0) * 100)::bigint), 0)::bigint,
         COALESCE(SUM((COALESCE(o.refunded_amount, 0) * 100)::bigint), 0)::bigint
  FROM public.orders o
  WHERE o.seller_id = _uid
    AND o.payment_status = 'paid'
    AND (_since IS NULL OR o.created_at >= _since)
    AND (_until IS NULL OR o.created_at < _until);
END;
$function$;
CREATE OR REPLACE FUNCTION public.admin_recanonicalize_identity(_actor uuid, _id uuid, _new_fingerprint text, _new_language text, _reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  existing uuid;
  old_fp text;
  old_lang text;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' AND (auth.uid() IS NULL OR _actor IS DISTINCT FROM auth.uid()) THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;
  IF NOT public.has_role(_actor, 'admin') THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;
  IF _id IS NULL OR NOT EXISTS (SELECT 1 FROM public.card_identities WHERE id = _id) THEN
    RAISE EXCEPTION 'Identity not found';
  END IF;
  IF _new_fingerprint IS NULL OR _new_fingerprint !~ '^[0-9a-f]{32}$' THEN
    RAISE EXCEPTION 'Invalid fingerprint';
  END IF;
  SELECT fingerprint, language INTO old_fp, old_lang FROM public.card_identities WHERE id = _id;
  SELECT id INTO existing FROM public.card_identities WHERE fingerprint = _new_fingerprint AND id <> _id LIMIT 1;
  IF existing IS NOT NULL THEN
    PERFORM public._merge_identity_refs(existing, _id);
    INSERT INTO public.admin_action_log (admin_id, action, target_table, target_id, before_state, after_state, reason)
    VALUES (_actor, 'identity_recanonicalize_merge', 'card_identities', existing,
            jsonb_build_object('id', _id, 'fingerprint', old_fp, 'language', old_lang),
            jsonb_build_object('survivor', existing, 'fingerprint', _new_fingerprint), _reason);
    RETURN jsonb_build_object('result', 'merged', 'survivor', existing);
  END IF;
  UPDATE public.card_identities SET fingerprint = _new_fingerprint, language = _new_language WHERE id = _id;
  INSERT INTO public.admin_action_log (admin_id, action, target_table, target_id, before_state, after_state, reason)
  VALUES (_actor, 'identity_recanonicalize', 'card_identities', _id,
          jsonb_build_object('fingerprint', old_fp, 'language', old_lang),
          jsonb_build_object('fingerprint', _new_fingerprint, 'language', _new_language), _reason);
  RETURN jsonb_build_object('result', 'updated', 'id', _id);
END;
$function$;
CREATE OR REPLACE FUNCTION public.admin_remove_role(_target_user uuid, _role app_role)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _caller uuid := auth.uid();
BEGIN
  LOCK TABLE public.user_roles IN SHARE ROW EXCLUSIVE MODE;
  LOCK TABLE public.user_suspensions IN SHARE MODE;
  PERFORM 1 FROM auth.users WHERE id=_caller FOR SHARE;
  IF NOT public.security_actor_active() THEN RAISE EXCEPTION 'Caller is not active'; END IF;
  IF _role='owner' OR EXISTS (SELECT 1 FROM public.user_roles WHERE user_id=_target_user AND role='owner') THEN
    RAISE EXCEPTION 'Cannot modify owner roles';
  END IF;
  IF public.has_role(_caller,'owner') THEN NULL;
  ELSIF public.has_role(_caller,'admin') THEN
    IF _role::text IN ('admin','moderator','support') OR public.is_staff_member(_target_user) THEN
      RAISE EXCEPTION 'Only the Owner can change staff roles';
    END IF;
  ELSE RAISE EXCEPTION 'Insufficient permissions'; END IF;
  DELETE FROM public.user_roles WHERE user_id=_target_user AND role=_role;
END;
$function$;
CREATE OR REPLACE FUNCTION public.admin_replay_finalize(_stream_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _caller uuid := auth.uid();
BEGIN
  IF _caller IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF NOT (public.has_role(_caller,'admin') OR public.has_role(_caller,'owner')) THEN
    RAISE EXCEPTION 'Insufficient permissions';
  END IF;
  -- Force ends_at into the past so finalize is permitted
  UPDATE public.live_streams SET ends_at = LEAST(ends_at, now() - interval '1 second')
   WHERE id = _stream_id AND ends_at IS NOT NULL;
  RETURN public.finalize_auction_round(_stream_id);
END;
$function$;
CREATE OR REPLACE FUNCTION public.admin_reset_seller_trust(_user_id uuid, _reason text)
 RETURNS seller_trust
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _row public.seller_trust;
BEGIN
  IF NOT (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'owner')) THEN
    RAISE EXCEPTION 'admin only';
  END IF;
  UPDATE public.seller_trust
     SET completed_deliveries = 0,
         tier = 'new',
         instant_release_pct = 10,
         pending_release_pct = 90,
         manual_override_pct = NULL,
         frozen = false,
         updated_at = now()
   WHERE user_id = _user_id
   RETURNING * INTO _row;

  INSERT INTO public.fraud_flags (user_id, flag_type, severity, auto_action, details)
  VALUES (_user_id, 'manual_trust_reset', 'medium', 'reset_progression',
          jsonb_build_object('admin_id', auth.uid(), 'reason', _reason));

  RETURN _row;
END $function$;
CREATE OR REPLACE FUNCTION public.admin_resolve_integrity_alert(_alert_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM _assert_owner();
  UPDATE financial_integrity_alerts
  SET resolved_at = now(), resolved_by = auth.uid()
  WHERE id = _alert_id;
END;
$function$;
CREATE OR REPLACE FUNCTION public.admin_revenue_by_period(_bucket text, _since timestamp with time zone DEFAULT NULL::timestamp with time zone, _until timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS TABLE(bucket_start timestamp with time zone, gross_cents bigint, losses_cents bigint, net_cents bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM public._assert_owner();
  IF _bucket NOT IN ('day','week','month','year') THEN
    RAISE EXCEPTION 'invalid bucket';
  END IF;
  RETURN QUERY
    SELECT date_trunc(_bucket, pr.created_at),
           COALESCE(SUM(CASE WHEN pr.amount_cents >= 0 THEN pr.amount_cents ELSE 0 END),0)::bigint,
           COALESCE(SUM(CASE WHEN pr.amount_cents < 0 THEN pr.amount_cents ELSE 0 END),0)::bigint,
           COALESCE(SUM(pr.amount_cents),0)::bigint
    FROM public.platform_revenue pr
    WHERE (_since IS NULL OR pr.created_at >= _since)
      AND (_until IS NULL OR pr.created_at < _until)
      AND NOT public.platform_revenue_kind_is_tax(pr.kind)
    GROUP BY 1 ORDER BY 1 ASC;
END;
$function$;
CREATE OR REPLACE FUNCTION public.admin_revenue_by_seller(_since timestamp with time zone DEFAULT NULL::timestamp with time zone, _until timestamp with time zone DEFAULT NULL::timestamp with time zone, _limit integer DEFAULT 50)
 RETURNS TABLE(seller_id uuid, username text, order_count bigint, gross_sales_cents bigint, commission_cents bigint, seller_payout_cents bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM _assert_owner();
  RETURN QUERY
  SELECT o.seller_id,
         (SELECT p.username FROM public.profiles p WHERE p.id = o.seller_id) AS username,
         COUNT(*)::bigint AS order_count,
         COALESCE(SUM((o.amount * 100)::bigint), 0)::bigint AS gross_sales_cents,
         COALESCE(SUM((COALESCE(o.commission_amount, 0) * 100)::bigint), 0)::bigint AS commission_cents,
         COALESCE(SUM((COALESCE(o.seller_payout_amount, 0) * 100)::bigint), 0)::bigint AS seller_payout_cents
  FROM public.orders o
  WHERE o.payment_status = 'paid'
    AND (_since IS NULL OR o.created_at >= _since)
    AND (_until IS NULL OR o.created_at < _until)
  GROUP BY o.seller_id
  ORDER BY commission_cents DESC
  LIMIT GREATEST(_limit, 1);
END;
$function$;
CREATE OR REPLACE FUNCTION public.admin_revenue_by_stream(_since timestamp with time zone DEFAULT NULL::timestamp with time zone, _until timestamp with time zone DEFAULT NULL::timestamp with time zone, _limit integer DEFAULT 50)
 RETURNS TABLE(stream_id uuid, stream_title text, order_count bigint, gross_sales_cents bigint, commission_cents bigint, shipping_cents bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM _assert_owner();
  RETURN QUERY
  SELECT o.stream_id,
         (SELECT s.title FROM public.live_streams s WHERE s.id = o.stream_id) AS stream_title,
         COUNT(*)::bigint AS order_count,
         COALESCE(SUM((o.amount * 100)::bigint), 0)::bigint AS gross_sales_cents,
         COALESCE(SUM((COALESCE(o.commission_amount, 0) * 100)::bigint), 0)::bigint AS commission_cents,
         COALESCE(SUM((COALESCE(o.shipping_amount, 0) * 100)::bigint), 0)::bigint AS shipping_cents
  FROM public.orders o
  WHERE o.stream_id IS NOT NULL
    AND o.payment_status = 'paid'
    AND (_since IS NULL OR o.created_at >= _since)
    AND (_until IS NULL OR o.created_at < _until)
  GROUP BY o.stream_id
  ORDER BY gross_sales_cents DESC
  LIMIT GREATEST(_limit, 1);
END;
$function$;
CREATE OR REPLACE FUNCTION public.admin_revenue_summary(_since timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS TABLE(kind platform_revenue_kind, total_cents bigint, count bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.has_role(auth.uid(), 'owner') THEN
    RAISE EXCEPTION 'forbidden';
  END IF;
  RETURN QUERY
    SELECT pr.kind, COALESCE(SUM(pr.amount_cents),0)::BIGINT, COUNT(*)::BIGINT
    FROM public.platform_revenue pr
    WHERE _since IS NULL OR pr.created_at >= _since
    GROUP BY pr.kind
    ORDER BY pr.kind;
END $function$;
CREATE OR REPLACE FUNCTION public.admin_run_financial_reconciliation(_since timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS TABLE(scanned_orders bigint, missing_commission bigint, missing_shipping_margin bigint, payout_drift bigint, new_alerts bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM _assert_owner();
  RETURN QUERY SELECT * FROM public.run_financial_reconciliation(
    COALESCE(_since, now() - interval '7 days')
  );
END;
$function$;
CREATE OR REPLACE FUNCTION public.admin_sales_tax_summary(_since timestamp with time zone DEFAULT NULL::timestamp with time zone, _until timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS TABLE(division text, environment text, collected_cents bigint, refunded_cents bigint, held_cents bigint, entry_count bigint, all_time_held_cents bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM public._assert_owner();
  RETURN QUERY
    WITH led AS (
      SELECT CASE
               WHEN o.id IS NULL THEN 'unassigned'
               WHEN o.stream_id IS NOT NULL THEN 'live'
               WHEN l.channel = 'pb_store' THEN 'pb_store'
               WHEN l.channel = 'bazaar' THEN 'pb_bazaar'
               ELSE 'marketplace'
             END AS d,
             pr.kind::text AS k,
             pr.amount_cents AS c,
             ((_since IS NULL OR pr.created_at >= _since) AND (_until IS NULL OR pr.created_at < _until)) AS in_period
      FROM public.platform_revenue pr
      LEFT JOIN public.orders o ON o.id = pr.order_id
      LEFT JOIN public.listings l ON l.id = o.listing_id
      WHERE public.platform_revenue_kind_is_tax(pr.kind)
    )
    SELECT led.d, 'production'::text,
           COALESCE(SUM(led.c) FILTER (WHERE led.in_period AND led.k = 'sales_tax_collected'), 0)::bigint,
           COALESCE(-SUM(led.c) FILTER (WHERE led.in_period AND led.k = 'sales_tax_refund'), 0)::bigint,
           COALESCE(SUM(led.c) FILTER (WHERE led.in_period), 0)::bigint,
           COUNT(*) FILTER (WHERE led.in_period)::bigint,
           COALESCE(SUM(led.c), 0)::bigint
    FROM led
    GROUP BY led.d
    UNION ALL
    SELECT 'pb_bazaar'::text, b.environment,
           COALESCE(SUM(b.tax_cents) FILTER (WHERE (_since IS NULL OR b.paid_at >= _since) AND (_until IS NULL OR b.paid_at < _until)), 0)::bigint,
           0::bigint,
           COALESCE(SUM(b.tax_cents) FILTER (WHERE (_since IS NULL OR b.paid_at >= _since) AND (_until IS NULL OR b.paid_at < _until)), 0)::bigint,
           COUNT(*) FILTER (WHERE (_since IS NULL OR b.paid_at >= _since) AND (_until IS NULL OR b.paid_at < _until))::bigint,
           COALESCE(SUM(b.tax_cents), 0)::bigint
    FROM public.bazaar_orders b
    WHERE b.paid_at IS NOT NULL
      AND b.tax_cents > 0
      AND b.status NOT IN ('pending_payment', 'canceled', 'payment_failed', 'expired')
    GROUP BY b.environment
    ORDER BY 1, 2;
END;
$function$;
CREATE OR REPLACE FUNCTION public.admin_set_seller_badge(_seller uuid, _action text, _note text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _uid uuid := auth.uid(); _before public.seller_badge_status; _state text;
BEGIN
  IF NOT (public.has_role(_uid,'admin') OR public.has_role(_uid,'owner')) THEN RAISE EXCEPTION 'Admins only'; END IF;
  IF _action NOT IN ('suspend','revoke','reinstate') THEN RAISE EXCEPTION 'Unknown action'; END IF;
  IF length(btrim(coalesce(_note,''))) < 5 THEN RAISE EXCEPTION 'A note of at least 5 characters is required'; END IF;
  PERFORM public.evaluate_trusted_seller(_seller);
  SELECT * INTO _before FROM public.seller_badge_status WHERE seller_id = _seller FOR UPDATE;
  _state := CASE _action WHEN 'suspend' THEN 'suspended' WHEN 'revoke' THEN 'revoked' ELSE 'none' END;
  UPDATE public.seller_badge_status SET admin_state = _state, admin_note = btrim(_note),
    trusted_active = (_state = 'none' AND trusted_eligible), updated_at = now() WHERE seller_id = _seller;
  INSERT INTO public.seller_badge_audit (seller_id, action, actor_id, note, metrics)
    VALUES (_seller, 'admin_' || _action, _uid, btrim(_note), _before.metrics);
  INSERT INTO public.admin_action_log (admin_id, action, target_table, subject_user_id, before_state, after_state, reason)
    VALUES (_uid, 'seller_badge_' || _action, 'seller_badge_status', _seller,
      jsonb_build_object('admin_state', _before.admin_state, 'trusted_active', _before.trusted_active),
      jsonb_build_object('admin_state', _state), btrim(_note));
END $function$;
CREATE OR REPLACE FUNCTION public.admin_set_verification_status(_target_user uuid, _status text, _reason text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _caller uuid := auth.uid(); _username text;
BEGIN
  IF _caller IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF NOT (public.has_role(_caller,'admin') OR public.has_role(_caller,'owner') OR public.has_role(_caller,'moderator')) THEN
    RAISE EXCEPTION 'Insufficient permissions';
  END IF;
  IF _status NOT IN ('approved','denied','reverify_required','pending') THEN
    RAISE EXCEPTION 'Invalid status';
  END IF;

  SELECT username INTO _username FROM public.profiles WHERE id = _target_user;

  UPDATE public.profiles
  SET verification_status = _status,
      verified_at = CASE WHEN _status = 'approved' THEN COALESCE(verified_at, now()) ELSE verified_at END,
      live_verified = CASE WHEN _status = 'approved' THEN true
                           WHEN _status IN ('denied','reverify_required') THEN false
                           ELSE live_verified END,
      seller_status = CASE
        WHEN _status = 'approved' AND seller_status IN ('pending','none') THEN 'approved'
        WHEN _status = 'denied' AND seller_status = 'pending' THEN 'denied'
        WHEN _status = 'reverify_required' AND seller_status = 'approved' THEN 'pending'
        ELSE seller_status END,
      verification_reason = _reason,
      verification_history = verification_history || jsonb_build_object(
        'event',_status,'by',_caller,'reason',_reason,'at',now()
      )
  WHERE id = _target_user;

  BEGIN
    INSERT INTO public.notifications (user_id, sender_id, type, body, link)
  VALUES (
    _target_user, _caller,
    'verification',
    CASE _status
      WHEN 'approved' THEN '✅ Your account is verified! You can now host & sell.'
      WHEN 'denied' THEN '❌ Verification denied' || COALESCE(': ' || _reason, '')
      WHEN 'reverify_required' THEN '⚠️ Re-verification required' || COALESCE(': ' || _reason, '')
      ELSE 'Verification updated'
    END,
    '/profile'
  );
  EXCEPTION WHEN OTHERS THEN NULL; -- a notice never blocks the action
  END;
END;
$function$;
CREATE OR REPLACE FUNCTION public.admin_shipping_margin(_since timestamp with time zone DEFAULT NULL::timestamp with time zone, _until timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS TABLE(shipping_charged_cents bigint, label_cost_cents bigint, shipping_gross_margin_cents bigint, adjustment_fees_cents bigint, adjustment_losses_cents bigint, net_shipping_margin_cents bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _charged bigint;
  _label bigint;
  _adj_fees bigint;
  _adj_losses bigint;
BEGIN
  PERFORM _assert_owner();

  SELECT
    COALESCE(SUM((COALESCE(o.shipping_amount, 0) * 100)::bigint), 0)::bigint,
    COALESCE(SUM(COALESCE(o.label_cost_cents, 0)), 0)::bigint
  INTO _charged, _label
  FROM public.orders o
  WHERE o.payment_status = 'paid'
    AND (_since IS NULL OR o.created_at >= _since)
    AND (_until IS NULL OR o.created_at < _until);

  SELECT COALESCE(SUM(pr.amount_cents), 0)::bigint
  INTO _adj_fees
  FROM public.platform_revenue pr
  WHERE pr.kind = 'shipping_adjustment_fee'
    AND pr.amount_cents > 0
    AND (_since IS NULL OR pr.created_at >= _since)
    AND (_until IS NULL OR pr.created_at < _until);

  SELECT COALESCE(SUM(pr.amount_cents), 0)::bigint
  INTO _adj_losses
  FROM public.platform_revenue pr
  WHERE pr.kind = 'shipping_adjustment_fee'
    AND pr.amount_cents < 0
    AND (_since IS NULL OR pr.created_at >= _since)
    AND (_until IS NULL OR pr.created_at < _until);

  shipping_charged_cents := _charged;
  label_cost_cents := _label;
  shipping_gross_margin_cents := _charged - _label;
  adjustment_fees_cents := _adj_fees;
  adjustment_losses_cents := _adj_losses;
  net_shipping_margin_cents := (_charged - _label) + _adj_fees + _adj_losses;
  RETURN NEXT;
END;
$function$;
CREATE OR REPLACE FUNCTION public.admin_waive_buyer_restriction(_buyer uuid, _notes text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _c uuid := auth.uid();
BEGIN
  IF NOT (public.has_role(_c,'admin') OR public.has_role(_c,'owner') OR public.has_role(_c,'moderator')) THEN RAISE EXCEPTION 'Insufficient permissions'; END IF;
  UPDATE public.profiles SET bid_restricted_until=NULL, bid_restricted_reason=NULL, unpaid_strikes=0 WHERE id=_buyer;
  UPDATE public.buyer_review_queue SET status='waived', resolved_by=_c, resolved_at=now(), resolution_notes=_notes WHERE buyer_id=_buyer AND status='pending';
  BEGIN
    INSERT INTO public.notifications (user_id, sender_id, type, body, link)
  VALUES (_buyer, _c, 'system', '✅ Your account restriction has been lifted. You can bid again.', '/');
  EXCEPTION WHEN OTHERS THEN NULL; -- a notice never blocks the action
  END;
END $function$;
CREATE OR REPLACE FUNCTION public.apply_ai_shipment_scan(_code text, _kind text DEFAULT 'photo'::text, _suggested_status text DEFAULT 'ready_for_dropoff'::text, _carrier text DEFAULT NULL::text, _confidence numeric DEFAULT NULL::numeric, _metadata jsonb DEFAULT NULL::jsonb)
 RETURNS TABLE(order_id uuid, prev_status text, new_status text, result text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_order_id uuid; v_prev text; v_new text; v_rank int; v_prev_rank int;
BEGIN
  IF NOT public.security_actor_active() THEN RAISE EXCEPTION 'Not authorized'; END IF;
  -- A seller's scan may advance an order up to "shipped" at most. "delivered"
  -- is never accepted from the caller.
  IF _suggested_status = 'delivered' THEN
    _suggested_status := 'shipped';
  ELSIF _suggested_status IS NULL OR _suggested_status NOT IN ('label_created','ready_for_dropoff','shipped') THEN
    _suggested_status := 'ready_for_dropoff';
  END IF;
  SELECT o.id, o.prep_status INTO v_order_id, v_prev
    FROM public.orders o WHERE o.tracking_number = _code AND o.seller_id = auth.uid()
    ORDER BY o.created_at DESC LIMIT 1;
  IF v_order_id IS NULL AND length(_code) >= 10 THEN
    SELECT o.id, o.prep_status INTO v_order_id, v_prev
      FROM public.orders o
      WHERE o.tracking_number IS NOT NULL
        AND (o.tracking_number ILIKE _code || '%' OR _code ILIKE o.tracking_number || '%')
        AND o.seller_id = auth.uid()
      ORDER BY o.created_at DESC LIMIT 1;
  END IF;
  IF v_order_id IS NULL THEN
    INSERT INTO public.shipping_scans(order_id, scanned_by, code, kind, result, carrier, suggested_status, ai_confidence, ai_metadata)
      VALUES (NULL, auth.uid(), _code, _kind,
        'unmatched',
        _carrier, _suggested_status, _confidence, _metadata);
    order_id := NULL; prev_status := NULL; new_status := NULL; result := 'unmatched';
    RETURN NEXT; RETURN;
  END IF;
  v_prev_rank := CASE COALESCE(v_prev,'label_pending')
    WHEN 'label_pending' THEN 0 WHEN 'label_created' THEN 1
    WHEN 'prepared' THEN 2 WHEN 'packed' THEN 3
    WHEN 'ready_for_dropoff' THEN 4 WHEN 'shipped' THEN 5
    WHEN 'delivered' THEN 6 ELSE 0 END;
  v_rank := CASE _suggested_status
    WHEN 'label_created' THEN 1 WHEN 'ready_for_dropoff' THEN 4
    WHEN 'shipped' THEN 5 ELSE 4 END;
  v_new := CASE WHEN v_rank > v_prev_rank THEN _suggested_status ELSE v_prev END;
  UPDATE public.orders
    SET prep_status = v_new,
        tracking_number = COALESCE(tracking_number, _code),
        carrier = COALESCE(carrier, _carrier),
        packed_at = COALESCE(packed_at, CASE WHEN v_new IN ('packed','ready_for_dropoff','shipped','delivered') THEN now() END),
        ready_at = COALESCE(ready_at, CASE WHEN v_new IN ('ready_for_dropoff','shipped','delivered') THEN now() END),
        dropoff_scanned_at = COALESCE(dropoff_scanned_at, CASE WHEN v_new IN ('shipped','delivered') THEN now() END),
        shipped_at = COALESCE(shipped_at, CASE WHEN v_new IN ('shipped','delivered') THEN now() END)
    WHERE id = v_order_id AND seller_id = auth.uid();
  INSERT INTO public.shipping_scans(order_id, scanned_by, code, kind, result, prev_status, new_status, carrier, suggested_status, ai_confidence, ai_metadata)
    VALUES (v_order_id, auth.uid(), _code, _kind, 'matched', v_prev, v_new, _carrier, _suggested_status, _confidence, _metadata);
  order_id := v_order_id; prev_status := v_prev; new_status := v_new; result := 'matched';
  RETURN NEXT;
END;
$function$;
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
CREATE OR REPLACE FUNCTION public.bazaar_stores_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  NEW.updated_at := now();
  IF auth.uid() IS NULL OR public.is_bazaar_admin(auth.uid()) THEN
    IF NEW.status = 'active' AND NEW.published_at IS NULL THEN NEW.published_at := now(); END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.store_type = 'pb_owned' THEN RAISE EXCEPTION 'PB-owned stores are created by PullBid administration'; END IF;
    IF NEW.status NOT IN ('draft','pending_review') THEN NEW.status := 'draft'; END IF;
    NEW.verification_status := CASE WHEN NEW.status = 'pending_review' THEN 'pending' ELSE 'unverified' END;
    NEW.review_notes := NULL; NEW.published_at := NULL;
  ELSE
    IF NEW.owner_id <> OLD.owner_id OR NEW.store_type <> OLD.store_type OR NEW.slug <> OLD.slug
       OR NEW.verification_status IS DISTINCT FROM OLD.verification_status AND NOT (OLD.status IN ('draft','rejected') AND NEW.status = 'pending_review' AND NEW.verification_status = 'pending')
       OR NEW.review_notes IS DISTINCT FROM OLD.review_notes OR NEW.published_at IS DISTINCT FROM OLD.published_at THEN
      RAISE EXCEPTION 'Not allowed to change review fields';
    END IF;
    IF NEW.status <> OLD.status AND NOT (
      (OLD.status IN ('draft','rejected') AND NEW.status = 'pending_review') OR
      (OLD.status = 'pending_review' AND NEW.status = 'draft') OR
      (OLD.status = 'active' AND NEW.status = 'closed')) THEN
      RAISE EXCEPTION 'Store status change requires review';
    END IF;
  END IF;
  RETURN NEW;
END $function$;
CREATE OR REPLACE FUNCTION public.bump_combo_streak(_stream_id uuid)
 RETURNS TABLE(combo_count integer, best_combo integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_prev int := 0; v_last timestamptz; v_new int; v_best int := 0;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Not authorized'; END IF;
  SELECT cs.combo_count, cs.last_bid_at, cs.best_combo
    INTO v_prev, v_last, v_best
    FROM public.user_combo_streaks cs
    WHERE cs.user_id = v_uid AND cs.stream_id = _stream_id;

  IF v_last IS NULL OR (now() - v_last) > interval '20 seconds' THEN
    v_new := 1;
  ELSE
    v_new := COALESCE(v_prev,0) + 1;
  END IF;

  v_best := GREATEST(COALESCE(v_best,0), v_new);

  INSERT INTO public.user_combo_streaks(user_id, stream_id, combo_count, best_combo, last_bid_at)
    VALUES (v_uid, _stream_id, v_new, v_best, now())
    ON CONFLICT (user_id, stream_id) DO UPDATE
      SET combo_count = EXCLUDED.combo_count,
          best_combo = GREATEST(public.user_combo_streaks.best_combo, EXCLUDED.combo_count),
          last_bid_at = now();

  combo_count := v_new; best_combo := v_best;
  RETURN NEXT;
END;
$function$;
CREATE OR REPLACE FUNCTION public.close_dispute_formal(p_dispute_id uuid, p_closure_reason text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
$function$;
CREATE OR REPLACE FUNCTION public.complete_reopened_investigation(p_dispute_id uuid, p_reopening_id uuid, p_findings text, p_corrective_action text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
$function$;
CREATE OR REPLACE FUNCTION public.enforce_late_shipments()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _stage_a int := 0; _stage_b int := 0; _stage_c int := 0; _stage_d int := 0;
  _o record;
  _b6  timestamptz;
  _b9  timestamptz;
  _b14 timestamptz;
BEGIN
  FOR _o IN
    SELECT id, seller_id, buyer_id, paid_at, shipping_due_at, ship_reminder_count, last_ship_reminder_at, title
      FROM public.orders
     WHERE payment_status = 'paid'
       AND status = 'pending'
       AND shipping_due_at IS NOT NULL
       AND shipping_due_at <= now()
  LOOP
    _b6  := public.add_business_days(_o.paid_at, 6);
    _b9  := public.add_business_days(_o.paid_at, 9);
    _b14 := public.add_business_days(_o.paid_at, 14);

    -- Stage A: gentle reminder once per 24h until shipped
    IF _o.last_ship_reminder_at IS NULL OR _o.last_ship_reminder_at < now() - interval '24 hours' THEN
      INSERT INTO public.notifications (user_id, sender_id, type, body, link)
      VALUES (_o.seller_id, _o.seller_id, 'shipping',
        '⏰ Reminder: ship "' || _o.title || '" — buyer is waiting.', '/store');
      UPDATE public.orders
         SET last_ship_reminder_at = now(),
             ship_reminder_count   = ship_reminder_count + 1
       WHERE id = _o.id;
      _stage_a := _stage_a + 1;
    END IF;

    -- Stage B: 6 business days late → mark late + warn
    IF now() >= _b6 AND NOT _o.id IN (SELECT id FROM public.orders WHERE id = _o.id AND is_late_shipment) THEN
      UPDATE public.orders SET is_late_shipment = true WHERE id = _o.id AND NOT is_late_shipment;
      UPDATE public.profiles SET late_shipment_count = late_shipment_count + 1 WHERE id = _o.seller_id;
      INSERT INTO public.notifications (user_id, sender_id, type, body, link)
      VALUES (_o.seller_id, _o.seller_id, 'warning',
        '⚠️ "' || _o.title || '" is past the 3-day shipping window. Repeated delays affect your seller standing.', '/store');
      INSERT INTO public.notifications (user_id, sender_id, type, body, link)
      VALUES (_o.buyer_id, _o.seller_id, 'shipping',
        '⏳ Your order "' || _o.title || '" has not shipped yet. We''re following up with the seller.', '/orders');
      _stage_b := _stage_b + 1;
    END IF;

    -- Stage C: 9 business days → payout hold + visibility penalty
    IF now() >= _b9 AND NOT (SELECT payout_held FROM public.orders WHERE id = _o.id) THEN
      UPDATE public.orders SET payout_held = true WHERE id = _o.id;
      UPDATE public.profiles
         SET payout_hold = true,
             visibility_penalty_until = GREATEST(COALESCE(visibility_penalty_until, now()), now() + interval '14 days')
       WHERE id = _o.seller_id;
      INSERT INTO public.notifications (user_id, sender_id, type, body, link)
      VALUES (_o.seller_id, _o.seller_id, 'warning',
        '🚫 Payout for "' || _o.title || '" is on hold and your store visibility is reduced for 14 days. Ship or refund to resolve.', '/store');
      _stage_c := _stage_c + 1;
    END IF;

    -- Stage D: 14 business days → admin/audit flag (no auto-suspend)
    IF now() >= _b14 THEN
      INSERT INTO public.audit_logs (actor_id, action, target_type, target_id, meta)
      VALUES (NULL, 'shipping_severely_late', 'order', _o.id,
        jsonb_build_object('seller_id', _o.seller_id, 'paid_at', _o.paid_at, 'days_late_business', 14));
      _stage_d := _stage_d + 1;
    END IF;
  END LOOP;

  -- Auto-clear payout_hold + visibility penalty when seller has zero late open orders
  UPDATE public.profiles p
     SET payout_hold = false
   WHERE payout_hold = true
     AND NOT EXISTS (
       SELECT 1 FROM public.orders o
        WHERE o.seller_id = p.id AND o.payout_held = true AND o.status = 'pending'
     );

  RETURN jsonb_build_object(
    'reminders', _stage_a, 'warnings', _stage_b,
    'payout_holds', _stage_c, 'severe', _stage_d, 'ran_at', now()
  );
END $function$;
CREATE OR REPLACE FUNCTION public.following_stores_cards(_me uuid)
 RETURNS TABLE(id text, kind text, seller_id uuid, created_at timestamp with time zone, title text, href text, image text, item_count integer, items jsonb, detail jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  WITH stores AS (
    SELECT p.id, p.username FROM public.follows f JOIN public.profiles p ON p.id = f.followee_id
    WHERE f.follower_id = _me AND p.is_seller IS TRUE AND p.seller_status = 'approved' AND NOT COALESCE(p.is_demo,false)
      AND NOT public.store_pair_blocked(_me, p.id)
  ), arrivals AS (
    SELECT s.id AS seller_id, s.username, date_trunc('hour', po.created_at) AS bucket, max(po.created_at) AS created_at, count(*)::int AS n,
      jsonb_agg(jsonb_build_object('id', l.id, 'title', l.title, 'image', l.image_url, 'price', COALESCE(l.price, l.buy_now_price, l.current_bid, l.starting_bid), 'auction', COALESCE(l.is_auction,false)) ORDER BY po.created_at DESC) AS items
    FROM public.posts po JOIN stores s ON s.id = po.user_id JOIN public.listings l ON l.id = po.activity_source_id AND l.seller_id = s.id
    WHERE po.activity_kind = 'merchandise' AND po.deleted_at IS NULL AND po.visibility = 'public' AND po.moderation_status = 'approved'
      AND po.created_at > now() - interval '30 days' AND public.community_listing_public(l) AND public.community_activity_preference(s.id,'merchandise')
    GROUP BY s.id, s.username, date_trunc('hour', po.created_at)
  )
  SELECT 'arrivals:'||a.seller_id||':'||extract(epoch FROM a.bucket)::bigint, 'new_arrivals', a.seller_id, a.created_at,
    CASE WHEN a.n = 1 THEN a.items->0->>'title' ELSE NULL END,
    CASE WHEN a.n = 1 THEN '/market/'||(a.items->0->>'id') ELSE '/seller/'||a.username END,
    a.items->0->>'image', a.n, (SELECT jsonb_agg(e) FROM (SELECT e FROM jsonb_array_elements(a.items) WITH ORDINALITY t(e, o) ORDER BY o LIMIT 6) x), NULL::jsonb
  FROM arrivals a
  UNION ALL
  SELECT 'event:'||e.id, e.kind, e.seller_id, e.created_at, l.title, '/market/'||l.id, l.image_url, 1,
    jsonb_build_array(jsonb_build_object('id', l.id, 'title', l.title, 'image', l.image_url, 'price', l.price, 'auction', false)),
    jsonb_build_object('old_price', e.old_price, 'new_price', l.price)
  FROM public.store_events e JOIN stores s ON s.id = e.seller_id JOIN public.listings l ON l.id = e.source_id AND l.seller_id = s.id
  WHERE e.kind IN ('price_drop','restock') AND e.created_at > now() - interval '30 days' AND public.community_listing_public(l)
    AND (e.kind <> 'price_drop' OR l.price <= e.new_price)
  UNION ALL
  SELECT 'event:'||e.id, 'store_update', e.seller_id, e.created_at, NULL, '/seller/'||s.username, NULL, 0, NULL,
    jsonb_build_object('first', e.first_publication, 'version', e.design_version)
  FROM public.store_events e JOIN stores s ON s.id = e.seller_id JOIN public.store_appearance a ON a.seller_id = s.id
  WHERE e.kind = 'store_update' AND e.created_at > now() - interval '30 days' AND a.published_at IS NOT NULL AND public.community_activity_preference(s.id,'store_design')
  UNION ALL
  SELECT 'show:'||sh.id, 'live_show', sh.seller_id, po.created_at, sh.title, '/shows/'||sh.id, COALESCE(sh.banner_url, sh.thumbnail_url), 0, NULL,
    jsonb_build_object('scheduled_for', sh.scheduled_for, 'live', false)
  FROM public.posts po JOIN stores s ON s.id = po.user_id JOIN public.scheduled_shows sh ON sh.id = po.activity_source_id AND sh.seller_id = s.id
  WHERE po.activity_kind = 'show' AND po.deleted_at IS NULL AND po.visibility = 'public' AND sh.scheduled_for > now() AND public.community_activity_preference(s.id,'show')
  UNION ALL
  SELECT 'live:'||ls.id, 'live_show', ls.seller_id, COALESCE(ls.started_at, ls.created_at), ls.title, '/live/'||ls.id, ls.thumbnail_url, 0, NULL,
    jsonb_build_object('live', true)
  FROM public.live_streams ls JOIN stores s ON s.id = ls.seller_id
  WHERE ls.status = 'live' AND ls.is_active IS TRUE AND NOT COALESCE(ls.is_private,false) AND NOT COALESCE(ls.is_demo,false) AND COALESCE(ls.mode,'sale') <> 'flex'
    AND COALESCE(ls.started_at, ls.created_at) > now() - interval '12 hours'
$function$;
CREATE OR REPLACE FUNCTION public.following_stores_feed(_filter text DEFAULT 'all'::text, _limit integer DEFAULT 40)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT jsonb_build_object(
    'seen_at', (SELECT seen_at FROM public.store_feed_seen WHERE user_id = auth.uid()),
    'stores', (SELECT count(*) FROM public.follows f JOIN public.profiles p ON p.id = f.followee_id WHERE f.follower_id = auth.uid() AND p.is_seller IS TRUE AND p.seller_status = 'approved' AND NOT COALESCE(p.is_demo,false) AND NOT public.store_pair_blocked(auth.uid(), p.id)),
    'cards', COALESCE((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC) FROM (
      SELECT c.*, p.username, p.shop_name, COALESCE(p.store_logo_url, p.avatar_url) AS logo, p.banner_url AS banner,
        c.created_at > COALESCE((SELECT seen_at FROM public.store_feed_seen WHERE user_id = auth.uid()), '-infinity'::timestamptz) AS unread
      FROM public.following_stores_cards(auth.uid()) c JOIN public.profiles p ON p.id = c.seller_id
      WHERE CASE COALESCE(_filter,'all') WHEN 'all' THEN true WHEN 'new_arrivals' THEN c.kind = 'new_arrivals'
        WHEN 'price_drops' THEN c.kind IN ('price_drop','restock') WHEN 'store_updates' THEN c.kind = 'store_update' WHEN 'live_shows' THEN c.kind = 'live_show' ELSE false END
      ORDER BY c.created_at DESC LIMIT LEAST(GREATEST(COALESCE(_limit,40),1),100)) x), '[]'::jsonb))
  WHERE auth.uid() IS NOT NULL
$function$;
CREATE OR REPLACE FUNCTION public.following_stores_list()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT COALESCE(jsonb_agg(jsonb_build_object('id', p.id, 'username', p.username, 'shop_name', p.shop_name, 'logo', COALESCE(p.store_logo_url, p.avatar_url),
    'followed_at', f.created_at, 'notify_on_live', f.notify_on_live, 'notify_new_listing', f.notify_new_listing, 'notify_auction_start', f.notify_auction_start,
    'notify_promotions', f.notify_promotions, 'notify_price_drop', f.notify_price_drop, 'notify_store_update', f.notify_store_update) ORDER BY f.created_at DESC), '[]'::jsonb)
  FROM public.follows f JOIN public.profiles p ON p.id = f.followee_id
  WHERE f.follower_id = auth.uid() AND p.is_seller IS TRUE AND p.seller_status = 'approved' AND NOT COALESCE(p.is_demo,false) AND NOT public.store_pair_blocked(auth.uid(), p.id)
$function$;
CREATE OR REPLACE FUNCTION public.get_public_recently_sold_v2(_limit integer DEFAULT 12, _channel text DEFAULT NULL::text, _category text DEFAULT NULL::text)
 RETURNS TABLE(sale_ref text, title text, image_url text, sold_price_cents bigint, sold_at timestamp with time zone, channel text, category text, item_condition text, purchasable boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT x.sale_ref, x.title, x.image_url, x.sold_price_cents, x.sold_at, x.channel, x.category, x.item_condition, false
  FROM (
    SELECT substr(encode(sha256(convert_to('recently-sold:o:' || o.id::text, 'UTF8')), 'hex'), 1, 20) AS sale_ref,
           left(o.title, 120) AS title,
           CASE WHEN o.item_image_url ~ '^https://' THEN o.item_image_url END AS image_url,
           (m.item_cents - least(m.item_cents, m.refund_cents))::bigint AS sold_price_cents,
           date_trunc('hour', o.paid_at) AS sold_at,
           CASE WHEN o.stream_id IS NOT NULL THEN 'live' WHEN l.channel = 'pb_store' THEN 'pb_store'
                WHEN l.vault_card_id IS NOT NULL OR o.vault_offer_id IS NOT NULL THEN 'vault' ELSE 'marketplace' END AS channel,
           left(nullif(btrim(l.category), ''), 60) AS category,
           left(l.condition::text, 40) AS item_condition
    FROM public.orders o
    JOIN public.profiles p ON p.id = o.seller_id
    LEFT JOIN public.listings l ON l.id = o.listing_id
    LEFT JOIN public.live_streams s ON s.id = o.stream_id
    CROSS JOIN LATERAL (SELECT greatest(0, round((o.amount - coalesce(o.shipping_amount, 0)) * 100))::bigint AS item_cents,
                               greatest(0, round(coalesce(o.refunded_amount, 0) * 100) - coalesce(o.refunded_tax_cents, 0))::bigint AS refund_cents) m
    WHERE o.payment_status = 'paid' AND o.paid_at IS NOT NULL
      AND o.status <> 'cancelled'
      AND m.item_cents > m.refund_cents                                  -- fully refunded sales are gone
      AND NOT o.is_giveaway
      AND (o.listing_id IS NOT NULL OR o.stream_id IS NOT NULL OR o.vault_offer_id IS NOT NULL)
      -- a sale agreed inside a Vault is shown only when every item in it is one any visitor may see
      -- and only when the sale really completed (a payment that arrived after its hold ended is being refunded, not sold)
      AND (o.vault_offer_id IS NULL OR EXISTS (SELECT 1 FROM public.vault_offers vo WHERE vo.id = o.vault_offer_id AND vo.paid_at IS NOT NULL))
      AND (o.vault_offer_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.vault_offer_items vi JOIN public.vault_cards vc ON vc.id = vi.card_id
             WHERE vi.offer_id = o.vault_offer_id AND NOT public.vault_card_visible_to(vc.user_id, vc.visibility, NULL)))
      AND (o.listing_id IS NULL OR (l.id IS NOT NULL AND NOT l.is_demo AND l.visibility = 'public' AND l.channel IN ('marketplace', 'pb_store')))
      AND (o.stream_id IS NULL OR (s.id IS NOT NULL AND NOT s.is_private AND NOT s.is_demo))
      AND NOT p.is_demo AND NOT public.is_user_suspended(o.seller_id)
      AND NOT EXISTS (SELECT 1 FROM public.disputes d WHERE (d.order_id = o.id OR d.rebook_order_id = o.id) AND (
                 d.lifecycle_status IN ('opened', 'evidence_pending', 'under_review', 'escalated')          -- open dispute: hidden for now
              OR (d.lifecycle_status IS NULL AND d.closed_at IS NULL AND d.resolved_at IS NULL)
              OR d.stripe_status IN ('needs_response', 'under_review', 'warning_needs_response', 'warning_under_review')  -- open chargeback
              OR d.stripe_status = 'lost' OR d.lifecycle_status = 'resolved_refund'))                        -- payment reversed: gone
      AND NOT EXISTS (SELECT 1 FROM public.order_cancellations c WHERE c.order_id = o.id AND c.status IN ('pending', 'escalated'))
    UNION ALL
    SELECT substr(encode(sha256(convert_to('recently-sold:b:' || i.id::text, 'UTF8')), 'hex'), 1, 20),
           left(i.title, 120), CASE WHEN i.image_url ~ '^https://' THEN i.image_url END,
           i.unit_price_cents::bigint, date_trunc('hour', b.paid_at), 'bazaar',
           left(nullif(btrim(pr.department), ''), 60), left(pr.condition, 40)
    FROM public.bazaar_orders b
    JOIN public.bazaar_order_items i ON i.order_id = b.id
    JOIN public.bazaar_stores st ON st.id = b.store_id
    JOIN public.bazaar_products pr ON pr.id = i.product_id
    WHERE b.environment = 'live' AND b.paid_at IS NOT NULL AND b.total_cents > 0      -- real payments only; test payments never
      AND b.status NOT IN ('pending_payment', 'payment_failed', 'expired', 'canceled')
      AND st.status = 'active' AND pr.status = 'published'
  ) x
  WHERE (_channel IS NULL OR x.channel = _channel)
    AND (_category IS NULL OR lower(x.category) = lower(_category))
  ORDER BY x.sold_at DESC, x.sale_ref
  LIMIT least(greatest(coalesce(_limit, 12), 1), 48) $function$;
CREATE OR REPLACE FUNCTION public.get_seller_recent_reviews(_seller_id uuid, _limit integer DEFAULT 20)
 RETURNS TABLE(id uuid, buyer_id uuid, buyer_username text, rating integer, shipping_rating integer, communication_rating integer, accuracy_rating integer, comment text, photo_urls text[], created_at timestamp with time zone, verified_purchase boolean, verified_live_auction boolean, seller_response jsonb, buyer_response jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT r.id, r.buyer_id, r.buyer_username, r.rating, r.shipping_rating, r.communication_rating, r.accuracy_rating,
    r.comment, r.photo_urls, r.created_at, r.verified_purchase, r.verified_live_auction,
    (SELECT to_jsonb(rr) FROM public.review_responses rr WHERE rr.review_id=r.id AND rr.author_role='seller' LIMIT 1),
    (SELECT to_jsonb(rr) FROM public.review_responses rr WHERE rr.review_id=r.id AND rr.author_role='buyer' LIMIT 1)
  FROM public.seller_reviews r
  WHERE r.seller_id=_seller_id AND public.social_users_unblocked(r.buyer_id)
  ORDER BY r.created_at DESC LIMIT GREATEST(1, LEAST(_limit, 200));
$function$;
CREATE OR REPLACE FUNCTION public.get_seller_stats(_seller_id uuid)
 RETURNS TABLE(completed_sales integer, total_sales integer, avg_rating numeric, avg_shipping_rating numeric, avg_communication_rating numeric, avg_accuracy_rating numeric, review_count integer, avg_shipping_days numeric, success_rate numeric, late_rate numeric, refund_rate numeric, cancel_rate numeric, on_time_rate numeric, avg_response_minutes integer, response_rate numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  WITH paid AS (SELECT * FROM public.orders WHERE seller_id=_seller_id AND payment_status IN ('paid','refunded')),
       shipped AS (SELECT * FROM paid WHERE shipped_at IS NOT NULL AND paid_at IS NOT NULL),
       reviews AS (SELECT id, rating, shipping_rating, communication_rating, accuracy_rating FROM public.seller_reviews WHERE seller_id=_seller_id)
  SELECT (SELECT COUNT(*)::int FROM paid WHERE status IN ('shipped','delivered')),
    (SELECT COUNT(*)::int FROM paid),
    COALESCE((SELECT ROUND(AVG(rating)::numeric,2) FROM reviews), 0),
    COALESCE((SELECT ROUND(AVG(shipping_rating)::numeric,2) FROM reviews), 0),
    COALESCE((SELECT ROUND(AVG(communication_rating)::numeric,2) FROM reviews WHERE communication_rating IS NOT NULL), 0),
    COALESCE((SELECT ROUND(AVG(accuracy_rating)::numeric,2) FROM reviews WHERE accuracy_rating IS NOT NULL), 0),
    (SELECT COUNT(*)::int FROM reviews),
    COALESCE((SELECT ROUND(AVG(EXTRACT(EPOCH FROM (shipped_at-paid_at))/86400)::numeric,2) FROM shipped), 0),
    CASE WHEN (SELECT COUNT(*) FROM paid WHERE status IN ('shipped','delivered','cancelled'))=0 THEN 0
         ELSE ROUND(100.0*(SELECT COUNT(*) FROM paid WHERE status='delivered')/NULLIF((SELECT COUNT(*) FROM paid WHERE status IN ('shipped','delivered','cancelled')),0),1) END,
    CASE WHEN (SELECT COUNT(*) FROM shipped)=0 THEN 0
         ELSE ROUND(100.0*(SELECT COUNT(*) FROM shipped s,paid p WHERE p.id=s.id AND p.shipping_due_at IS NOT NULL AND p.shipped_at>p.shipping_due_at)/(SELECT COUNT(*) FROM shipped),1) END,
    CASE WHEN (SELECT COUNT(*) FROM paid)=0 THEN 0 ELSE ROUND(100.0*(SELECT COUNT(*) FROM paid WHERE refunded_at IS NOT NULL)/(SELECT COUNT(*) FROM paid),1) END,
    CASE WHEN (SELECT COUNT(*) FROM paid)=0 THEN 0 ELSE ROUND(100.0*(SELECT COUNT(*) FROM paid WHERE status='cancelled')/(SELECT COUNT(*) FROM paid),1) END,
    CASE WHEN (SELECT COUNT(*) FROM shipped)=0 THEN 100
         ELSE ROUND(100.0-(100.0*(SELECT COUNT(*) FROM shipped s,paid p WHERE p.id=s.id AND p.shipping_due_at IS NOT NULL AND p.shipped_at>p.shipping_due_at)/(SELECT COUNT(*) FROM shipped)),1) END,
    (SELECT avg_response_minutes FROM public.profiles WHERE id=_seller_id),
    CASE WHEN (SELECT COUNT(*) FROM reviews)=0 THEN 0
         ELSE ROUND(100.0*(SELECT COUNT(*) FROM public.review_responses rr JOIN reviews r ON r.id=rr.review_id WHERE rr.author_role='seller')/(SELECT COUNT(*) FROM reviews),1) END;
$function$;
CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role app_role)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT EXISTS (SELECT 1 FROM public.user_roles r JOIN auth.users u ON u.id=r.user_id
    WHERE r.user_id=_user_id AND r.role=_role AND u.deleted_at IS NULL
      AND (u.banned_until IS NULL OR u.banned_until <= now()))
    AND NOT public.is_user_suspended(_user_id);
$function$;
CREATE OR REPLACE FUNCTION public.is_staff_member(_user_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role IN ('owner','admin','moderator','support'))
$function$;
CREATE OR REPLACE FUNCTION public.list_followers(_user uuid)
 RETURNS TABLE(id uuid, username text, avatar_url text, seller_status text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT p.id, p.username, p.avatar_url, p.seller_status
  FROM public.follows f JOIN public.profiles p ON p.id = f.follower_id
  WHERE f.followee_id = _user
    AND public.social_users_unblocked(_user)
    AND public.social_users_unblocked(p.id)
    AND (auth.uid() = _user OR public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'owner')
         OR COALESCE((SELECT show_followers_list FROM public.profiles WHERE id = _user), true))
  ORDER BY f.created_at DESC
$function$;
CREATE OR REPLACE FUNCTION public.list_following(_user uuid)
 RETURNS TABLE(id uuid, username text, avatar_url text, seller_status text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT p.id, p.username, p.avatar_url, p.seller_status
  FROM public.follows f JOIN public.profiles p ON p.id = f.followee_id
  WHERE f.follower_id = _user
    AND public.social_users_unblocked(_user)
    AND public.social_users_unblocked(p.id)
    AND (auth.uid() = _user OR public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'owner')
         OR COALESCE((SELECT show_following_list FROM public.profiles WHERE id = _user), true))
  ORDER BY f.created_at DESC
$function$;
CREATE OR REPLACE FUNCTION public.list_public_upcoming_queue(_stream_id uuid)
 RETURNS TABLE(id uuid, stream_id uuid, "position" integer, title text, image_url text, description text, starting_bid numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 SELECT q.id,q.stream_id,q.position,q.title,q.image_url,q.description,q.starting_bid
 FROM public.auction_queue q JOIN public.live_streams s ON s.id=q.stream_id
 WHERE q.stream_id=_stream_id AND q.visibility='public' AND q.status='queued'
 AND q.sold_to IS NULL AND s.is_private IS FALSE AND s.status IN ('live','scheduled')
 ORDER BY q.position,q.id LIMIT 200
$function$;
CREATE OR REPLACE FUNCTION public.live_test_actor_role()
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT role::text FROM public.user_roles WHERE user_id = auth.uid() AND role::text IN ('owner','admin')
  ORDER BY CASE role::text WHEN 'owner' THEN 0 ELSE 1 END LIMIT 1 $function$;
CREATE OR REPLACE FUNCTION public.mark_order_ready(_order_id uuid)
 RETURNS TABLE(prev_status text, new_status text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_seller uuid; v_prev text;
BEGIN
  SELECT seller_id, prep_status INTO v_seller, v_prev FROM public.orders WHERE id = _order_id;
  IF v_seller IS NULL THEN RAISE EXCEPTION 'Order not found'; END IF;
  IF v_seller <> auth.uid() THEN RAISE EXCEPTION 'Not authorized'; END IF;
  UPDATE public.orders
    SET prep_status = 'ready_for_dropoff',
        ready_at = COALESCE(ready_at, now()),
        packed_at = COALESCE(packed_at, now())
    WHERE id = _order_id AND prep_status NOT IN ('shipped','delivered');
  prev_status := v_prev; new_status := 'ready_for_dropoff';
  RETURN NEXT;
END;
$function$;
CREATE OR REPLACE FUNCTION public.notify_buyer_on_prep_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  msg text;
BEGIN
  IF NEW.prep_status IS DISTINCT FROM OLD.prep_status THEN
    msg := CASE NEW.prep_status
      WHEN 'packed' THEN 'Your order has been packed: ' || NEW.title
      WHEN 'ready_for_dropoff' THEN 'Your order is ready for shipment: ' || NEW.title
      WHEN 'shipped' THEN 'Your package has been shipped: ' || NEW.title
      ELSE NULL
    END;
    IF msg IS NOT NULL THEN
      INSERT INTO public.notifications(user_id, type, body, link, sender_id)
        VALUES (NEW.buyer_id, 'order_' || NEW.prep_status, msg, '/orders', NEW.seller_id);
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;
CREATE OR REPLACE FUNCTION public.orders_set_shipping_due()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.payment_status = 'paid' AND NEW.paid_at IS NOT NULL
     AND NEW.shipping_due_at IS NULL
     AND NEW.status = 'pending' THEN
    NEW.shipping_due_at := public.add_business_days(NEW.paid_at, 3);
  END IF;
  -- Clear late flag when shipped
  IF NEW.status IN ('shipped','delivered','cancelled') THEN
    NEW.is_late_shipment := COALESCE(NEW.is_late_shipment, false);
  END IF;
  RETURN NEW;
END $function$;
CREATE OR REPLACE FUNCTION public.personal_profile_by_username(_username text)
 RETURNS TABLE(id uuid, username text, avatar_url text, bio text, banner_url text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ SELECT p.id,p.username,p.avatar_url,p.bio,p.banner_url FROM public.profiles p WHERE lower(p.username)=lower(_username) AND public.social_users_unblocked(p.id) LIMIT 1 $function$;
CREATE OR REPLACE FUNCTION public.pickup_answer_appointment(_appointment uuid, _user uuid, _accept boolean, _lat double precision DEFAULT NULL::double precision, _lng double precision DEFAULT NULL::double precision, _address text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
CREATE OR REPLACE FUNCTION public.pickup_check_in(_order_id uuid, _user uuid, _lat double precision, _lng double precision, _accuracy_m numeric, _reading_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
CREATE OR REPLACE FUNCTION public.pickup_checkout_open(_buyer uuid, _listing uuid, _merchandise_cents bigint, _seller_payout_cents bigint, _environment text, _policy_version text, _accepted_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _seller uuid; _title text; _image text; _city text; _stock integer; _sold integer; _order uuid; c public.pickup_checkouts%ROWTYPE; s public.pickup_protection_settings%ROWTYPE;
BEGIN
  SELECT * INTO s FROM public.pickup_protection_settings;
  IF NOT s.enabled THEN RAISE EXCEPTION 'local pickup protection is switched off'; END IF;
  IF _environment IS DISTINCT FROM 'sandbox' THEN RAISE EXCEPTION 'real pickup payments are not released'; END IF;
  SELECT l.seller_id, l.title, l.image_url, GREATEST(COALESCE(l.quantity,1),1), COALESCE(l.sold_count,0), p.city INTO _seller, _title, _image, _stock, _sold, _city FROM public.listings l JOIN public.listing_pickup_options o ON o.listing_id = l.id AND o.mode <> 'shipping'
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
    ship_name, ship_address, ship_city, ship_zip)
  VALUES (_seller, _buyer, _listing, 1, _image, COALESCE(_title, 'Local Pickup item'), _merchandise_cents / 100.0, _seller_payout_cents / 100.0, 'pending', 'pending', 0, NULL, 'pending_shipment',
    'Local Pickup', 'In-person handover (no shipping)', COALESCE(_city, 'Local Pickup'), '') RETURNING id INTO _order;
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
CREATE OR REPLACE FUNCTION public.pickup_location_update(_order_id uuid, _user uuid, _lat double precision, _lng double precision, _accuracy_m numeric, _reading_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
CREATE OR REPLACE FUNCTION public.pickup_meeting_address(_order_id uuid, _user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
CREATE OR REPLACE FUNCTION public.pickup_propose_appointment(_order_id uuid, _user uuid, _starts_at timestamp with time zone, _lat double precision DEFAULT NULL::double precision, _lng double precision DEFAULT NULL::double precision, _address text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
CREATE OR REPLACE FUNCTION public.pickup_record_liveness(_order_id uuid, _user uuid, _provider text, _reference text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
CREATE OR REPLACE FUNCTION public.pickup_sweep_overdue()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
CREATE OR REPLACE FUNCTION public.prevent_profile_privilege_escalation()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') THEN RETURN NEW; END IF;
  IF auth.uid() IS NOT NULL AND (public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'owner'::public.app_role)) THEN RETURN NEW; END IF;

  -- Identity, approval and verification: staff or server only.
  NEW.id := OLD.id; NEW.public_id := OLD.public_id; NEW.created_at := OLD.created_at;
  NEW.seller_status := OLD.seller_status; NEW.id_status := OLD.id_status; NEW.id_document_url := OLD.id_document_url;
  NEW.live_verified := OLD.live_verified; NEW.creator_tier := OLD.creator_tier;
  NEW.verification_status := OLD.verification_status; NEW.verified_at := OLD.verified_at; NEW.verification_reason := OLD.verification_reason;
  NEW.verification_requested_at := OLD.verification_requested_at; NEW.verification_history := OLD.verification_history;
  NEW.age_verified := OLD.age_verified; NEW.age_verified_at := OLD.age_verified_at;
  NEW.tos_accepted := OLD.tos_accepted; NEW.tos_accepted_at := OLD.tos_accepted_at;
  NEW.guidelines_accepted := OLD.guidelines_accepted; NEW.guidelines_accepted_at := OLD.guidelines_accepted_at;
  NEW.agreements_version := OLD.agreements_version; NEW.agreements_completed_at := OLD.agreements_completed_at; NEW.agreements_review_required := OLD.agreements_review_required;
  NEW.seller_agreement_version := OLD.seller_agreement_version; NEW.seller_agreement_accepted_at := OLD.seller_agreement_accepted_at; NEW.seller_agreement_review_required := OLD.seller_agreement_review_required;
  NEW.is_demo := OLD.is_demo; NEW.original_username_assigned_at := OLD.original_username_assigned_at; NEW.shop_name_changes := OLD.shop_name_changes;
  -- Payments and money.
  NEW.stripe_account_id := OLD.stripe_account_id; NEW.stripe_payouts_enabled := OLD.stripe_payouts_enabled;
  NEW.stripe_charges_enabled := OLD.stripe_charges_enabled; NEW.stripe_onboarding_status := OLD.stripe_onboarding_status;
  NEW.balance_cents := OLD.balance_cents; NEW.payout_hold := OLD.payout_hold;
  -- Trust, penalties and earned statistics.
  NEW.risk_flag := OLD.risk_flag; NEW.selling_restricted_until := OLD.selling_restricted_until; NEW.visibility_penalty_until := OLD.visibility_penalty_until;
  NEW.bid_restricted_until := OLD.bid_restricted_until; NEW.bid_restricted_reason := OLD.bid_restricted_reason; NEW.unpaid_strikes := OLD.unpaid_strikes;
  NEW.report_count := OLD.report_count; NEW.late_shipment_count := OLD.late_shipment_count; NEW.avg_response_minutes := OLD.avg_response_minutes;
  NEW.streaming_badge := OLD.streaming_badge; NEW.total_stream_minutes := OLD.total_stream_minutes;
  NEW.current_streak := OLD.current_streak; NEW.longest_streak := OLD.longest_streak; NEW.last_login_date := OLD.last_login_date;
  -- The app lets a member switch these on for themselves; they can never switch them off or fake the condition.
  NEW.is_seller := COALESCE(OLD.is_seller, false) OR COALESCE(NEW.is_seller, false);
  NEW.buyer_verified := COALESCE(OLD.buyer_verified, false) OR (COALESCE(NEW.buyer_verified, false)
    AND NULLIF(btrim(NEW.full_name), '') IS NOT NULL AND NULLIF(btrim(NEW.phone), '') IS NOT NULL AND NULLIF(btrim(NEW.address_line1), '') IS NOT NULL
    AND NULLIF(btrim(NEW.address_city), '') IS NOT NULL AND NULLIF(btrim(NEW.address_zip), '') IS NOT NULL);
  -- Phone confirmation has no real code check yet (no text-message service connected), so it stays self-declared, switch-on only.
  IF COALESCE(OLD.phone_verified, false) THEN NEW.phone_verified := true; NEW.phone_verified_at := OLD.phone_verified_at; END IF;
  RETURN NEW;
END;
$function$;
CREATE OR REPLACE FUNCTION public.public_listing_boosts(_department text DEFAULT 'all'::text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
SELECT COALESCE(jsonb_agg(jsonb_build_object(
  'boost_id', b.id, 'boost_kind', b.kind, 'boost_weight', b.weight, 'boost_ends_at', b.ends_at,
  'id',l.id,'title',l.title,'image_url',l.image_url,'seller_id',l.seller_id,'category',l.category,'department',COALESCE(l.department,'collectibles'),
  'condition',l.condition,'price',l.price,'buy_now_price',l.buy_now_price,'current_bid',l.current_bid,'starting_bid',l.starting_bid,
  'is_auction',l.is_auction,'listing_type',l.listing_type,'accepts_offers',l.accepts_offers,'quantity',l.quantity,'sold_count',l.sold_count,
  'expires_at',l.expires_at,'auction_ends_at',l.auction_ends_at,'created_at',l.created_at,'storefront_name',p.shop_name,'storefront_username',p.username)), '[]'::jsonb)
FROM public.listing_boosts b JOIN public.listings l ON l.id=b.listing_id LEFT JOIN public.profiles p ON p.id=l.seller_id
WHERE b.status='active' AND b.starts_at<=now() AND b.ends_at>now()
  AND l.visibility='public' AND l.expires_at>now() AND l.auction_status NOT IN ('draft','private','cancelled')
  AND (_department='all' OR COALESCE(l.department,'collectibles')=_department);
$function$;
CREATE OR REPLACE FUNCTION public.public_listing_presentation(_listing_ids uuid[])
 RETURNS TABLE(listing_id uuid, image_url text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT l.id, v.ai_image_url
  FROM (
    SELECT DISTINCT x.id
    FROM unnest(coalesce(_listing_ids, '{}'::uuid[])) WITH ORDINALITY AS x(id, ord)
    WHERE x.ord <= 60
  ) wanted
  JOIN public.listings l ON l.id = wanted.id
  JOIN public.vault_cards v ON v.id = l.vault_card_id
  WHERE l.visibility = 'public' AND NOT l.is_demo AND NOT v.is_demo
    AND v.ai_image_url ~ '^https://' AND v.image_source = 'ai_generated'
    AND NOT v.needs_review
    AND (v.card_identity_id IS NOT NULL OR v.master_identity_id IS NOT NULL OR v.confirmed_by IS NOT NULL)
  ORDER BY l.id
$function$;
CREATE OR REPLACE FUNCTION public.public_profile_by_username(_username text)
 RETURNS TABLE(id uuid, username text, avatar_url text, public_id text, is_seller boolean, seller_status text, buyer_verified boolean, phone_verified boolean, created_at timestamp with time zone, shop_name text, bio text, banner_url text, accent_color text, social_links jsonb, featured_listing_ids uuid[])
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT id, username, avatar_url, public_id, is_seller, seller_status,
         buyer_verified, NULL::boolean, created_at,
         shop_name, bio, banner_url, accent_color, social_links, featured_listing_ids
  FROM public.profiles
  WHERE length(btrim(coalesce(_username,''))) > 0 AND lower(username) = lower(btrim(_username))
    AND public.social_users_unblocked(id)
  LIMIT 1
$function$;
CREATE OR REPLACE FUNCTION public.public_profiles_by_ids(_ids uuid[])
 RETURNS TABLE(id uuid, username text, avatar_url text, public_id text, is_seller boolean, seller_status text, buyer_verified boolean, phone_verified boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT id, username, avatar_url, public_id, is_seller, seller_status,
         buyer_verified, phone_verified
  FROM public.profiles
  WHERE id = ANY(_ids[1:200])
    AND (auth.uid() IS NOT NULL OR is_seller IS TRUE)
$function$;
CREATE OR REPLACE FUNCTION public.reconcile_dispute_participants(p_dispute_id uuid, p_buyer_id uuid, p_seller_id uuid, p_order_id uuid DEFAULT NULL::uuid, p_notes text DEFAULT NULL::text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
$function$;
CREATE OR REPLACE FUNCTION public.record_appeal_decision(p_appeal_id uuid, p_outcome text, p_findings text, p_corrective_actions text DEFAULT NULL::text, p_refund_amount_cents integer DEFAULT 0, p_return_required boolean DEFAULT false)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
$function$;
CREATE OR REPLACE FUNCTION public.record_initial_dispute_decision(p_dispute_id uuid, p_outcome text, p_summary text, p_awarded_amount_cents integer DEFAULT 0, p_requires_return boolean DEFAULT false)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
$function$;
CREATE OR REPLACE FUNCTION public.register_shipping_scan(_code text, _kind text DEFAULT 'tracking'::text)
 RETURNS TABLE(order_id uuid, prev_status text, new_status text, result text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_order_id uuid; v_prev text; v_new text;
BEGIN
  IF NOT public.security_actor_active() THEN RAISE EXCEPTION 'Not authorized'; END IF;

  -- Exact tracking number, caller's own orders only
  SELECT o.id, o.prep_status INTO v_order_id, v_prev
    FROM public.orders o
    WHERE o.tracking_number = _code AND o.seller_id = auth.uid()
    ORDER BY o.created_at DESC LIMIT 1;

  -- Fallback: by order short id (first 8 chars), caller's own orders only
  IF v_order_id IS NULL AND length(_code) >= 8 THEN
    SELECT o.id, o.prep_status INTO v_order_id, v_prev
      FROM public.orders o
      WHERE substr(o.id::text,1,8) = lower(substr(_code,1,8))
        AND o.seller_id = auth.uid()
      LIMIT 1;
  END IF;

  -- Anything that is not the caller's own order looks the same: unmatched.
  IF v_order_id IS NULL THEN
    INSERT INTO public.shipping_scans(order_id, scanned_by, code, kind, result)
      VALUES (NULL, auth.uid(), _code, _kind, 'unmatched');
    order_id := NULL; prev_status := NULL; new_status := NULL; result := 'unmatched';
    RETURN NEXT; RETURN;
  END IF;

  v_new := CASE WHEN v_prev IN ('shipped','delivered') THEN v_prev ELSE 'ready_for_dropoff' END;

  UPDATE public.orders
    SET prep_status = v_new,
        ready_at = COALESCE(ready_at, now()),
        packed_at = COALESCE(packed_at, now()),
        dropoff_scanned_at = COALESCE(dropoff_scanned_at, now())
    WHERE id = v_order_id AND seller_id = auth.uid();

  INSERT INTO public.shipping_scans(order_id, scanned_by, code, kind, result, prev_status, new_status)
    VALUES (v_order_id, auth.uid(), _code, _kind, 'matched', v_prev, v_new);

  order_id := v_order_id; prev_status := v_prev; new_status := v_new; result := 'matched';
  RETURN NEXT;
END;
$function$;
CREATE OR REPLACE FUNCTION public.reopen_dispute_for_investigation(p_dispute_id uuid, p_reason text, p_scope text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
$function$;
CREATE OR REPLACE FUNCTION public.search_marketplace(_query text DEFAULT ''::text, _department text DEFAULT 'all'::text, _filters jsonb DEFAULT '{}'::jsonb, _page integer DEFAULT 1, _limit integer DEFAULT 40)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
WITH catalog AS (
 SELECT l.*, COALESCE(l.department, 'collectibles') AS dept, p.username AS storefront_username,p.shop_name AS storefront_name,
 CASE WHEN l.is_auction THEN COALESCE(l.current_bid,l.starting_bid,0) ELSE COALESCE(l.price,l.buy_now_price,0) END AS display_price
 FROM public.listings l LEFT JOIN public.profiles p ON p.id=l.seller_id
 WHERE l.visibility='public' AND l.expires_at>now() AND l.auction_status NOT IN ('draft','private','cancelled')
 -- Availability correction: a listing closed by a sale, an accepted offer, an auction or a trade, or with no stock left, is never offered.
 AND l.closed_at IS NULL AND COALESCE(l.sold_count,0) < GREATEST(1, COALESCE(l.quantity,1))
 AND (l.is_auction OR COALESCE(l.price,l.buy_now_price,0)>0 OR l.accepts_offers OR l.listing_type IN ('offer','trade'))
), matched AS (
 SELECT * FROM catalog l WHERE (_department='all' OR l.dept=_department)
 AND (trim(_query)='' OR strpos(lower(concat_ws(' ',title,description,category,dept,replace(dept,'_',' '),tcg_set,tcg_number,product_details::text,storefront_username,storefront_name, CASE dept WHEN 'collectibles' THEN 'Trading Cards Collectibles' WHEN 'tools' THEN 'Tools Equipment Power tools' WHEN 'home' THEN 'Home Furniture' WHEN 'sports_outdoors' THEN 'Sports Outdoors' WHEN 'business' THEN 'Business Industrial' WHEN 'music' THEN 'Music Entertainment' ELSE dept END, CASE category WHEN 'pokemon' THEN 'Pokémon Pokemon' WHEN 'one_piece' THEN 'One Piece' WHEN 'magic' THEN 'Magic The Gathering' WHEN 'yugioh' THEN 'Yu-Gi-Oh' WHEN 'sports' THEN 'Sports Cards' ELSE replace(category,'_',' ') END)),lower(left(trim(_query),200)))>0)
 AND NOT EXISTS (SELECT 1 FROM jsonb_each_text(CASE WHEN jsonb_typeof(_filters)='object' THEN _filters ELSE '{}'::jsonb END) f WHERE f.value<>'' AND CASE
 WHEN f.key='category' THEN l.category IS DISTINCT FROM f.value
 WHEN f.key='condition' THEN COALESCE(l.product_details->>'condition',l.condition::text,'')<>f.value
 WHEN f.key='set' THEN strpos(lower(COALESCE(l.tcg_set,'')),lower(f.value))=0
 WHEN f.key='number' THEN strpos(lower(COALESCE(l.tcg_number,'')),lower(f.value))=0
 WHEN f.key='min_price' THEN CASE WHEN f.value ~ '^\d+(\.\d+)?$' THEN display_price<f.value::numeric ELSE true END
 WHEN f.key='max_price' THEN CASE WHEN f.value ~ '^\d+(\.\d+)?$' THEN display_price>f.value::numeric ELSE true END
 WHEN f.key='max_mileage' THEN CASE WHEN f.value ~ '^\d+$' AND COALESCE(l.product_details->>'mileage','') ~ '^\d+$' THEN (l.product_details->>'mileage')::numeric>f.value::numeric ELSE true END
 WHEN f.key='kind' THEN CASE f.value WHEN 'auction' THEN NOT l.is_auction WHEN 'buy_now' THEN l.is_auction OR display_price<=0 WHEN 'make_offer' THEN NOT (l.accepts_offers OR l.listing_type='offer') WHEN 'ending_soon' THEN l.auction_ends_at IS NULL OR l.auction_ends_at<=now() OR l.auction_ends_at>now()+interval '24 hours' WHEN 'trending' THEN NOT(l.is_auction AND COALESCE(l.current_bid,0)>COALESCE(l.starting_bid,0)) ELSE false END
 WHEN f.key='sort' THEN false
 ELSE strpos(lower(COALESCE(l.product_details->>f.key,'')),lower(f.value))=0 END)
), page AS (
 SELECT jsonb_build_object('id',id,'title',title,'description',description,'image_url',image_url,'back_image_url',back_image_url,'seller_id',seller_id,'category',category,'department',dept,'product_details',product_details,'condition',condition,'tcg_set',tcg_set,'tcg_number',tcg_number,'price',price,'buy_now_price',buy_now_price,'current_bid',current_bid,'starting_bid',starting_bid,'is_auction',is_auction,'listing_type',listing_type,'accepts_offers',accepts_offers,'quantity',quantity,'sold_count',sold_count,'expires_at',expires_at,'auction_ends_at',auction_ends_at,'created_at',created_at,'storefront_name',storefront_name,'storefront_username',storefront_username) AS item
 FROM matched ORDER BY CASE WHEN _filters->>'sort'='price_asc' THEN display_price END ASC, CASE WHEN _filters->>'sort'='price_desc' THEN display_price END DESC, CASE WHEN _filters->>'sort'='ending_soon' THEN auction_ends_at END ASC NULLS LAST,created_at DESC,id
 LIMIT greatest(1,least(_limit,60)) OFFSET (greatest(1,least(_page,10000))-1)*greatest(1,least(_limit,60))
) SELECT jsonb_build_object('items',COALESCE((SELECT jsonb_agg(item) FROM page),'[]'::jsonb),'total',(SELECT count(*) FROM matched));
$function$;
CREATE OR REPLACE FUNCTION public.search_public_profiles(_query text, _limit integer DEFAULT 10)
 RETURNS TABLE(id uuid, username text, avatar_url text, is_seller boolean, seller_status text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  WITH q AS (SELECT replace(replace(replace(btrim(coalesce(_query,'')), '\', '\\'), '%', '\%'), '_', '\_') AS v)
  SELECT p.id, p.username, p.avatar_url, p.is_seller, p.seller_status
  FROM public.profiles p, q
  WHERE length(q.v) >= 1 AND p.username ILIKE '%' || q.v || '%'
    AND (auth.uid() IS NOT NULL OR p.is_seller IS TRUE)
    AND public.social_users_unblocked(p.id)
    AND NOT public.account_is_deactivated(p.id)
  LIMIT GREATEST(1, LEAST(_limit, 25))
$function$;
CREATE OR REPLACE FUNCTION public.search_users(_query text, _limit integer DEFAULT 25)
 RETURNS TABLE(id uuid, username text, avatar_url text, shop_name text, full_name text, is_seller boolean, seller_status text, live_verified boolean, follower_count bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  WITH q AS (SELECT replace(replace(replace(btrim(coalesce(_query,'')), '\', '\\'), '%', '\%'), '_', '\_') AS v)
  SELECT p.id, p.username, p.avatar_url, p.shop_name, NULL::text,
         p.is_seller, p.seller_status, p.live_verified,
         COALESCE((SELECT count(*) FROM public.follows f WHERE f.followee_id = p.id), 0)
  FROM public.profiles p, q
  WHERE length(q.v) >= 2
    AND (p.username ILIKE '%' || q.v || '%' OR p.shop_name ILIKE '%' || q.v || '%')
    AND (auth.uid() IS NOT NULL OR p.is_seller IS TRUE)
    AND public.social_users_unblocked(p.id)
    AND NOT public.account_is_deactivated(p.id)
  ORDER BY
    CASE WHEN p.username ILIKE q.v || '%' THEN 0
         WHEN p.shop_name ILIKE q.v || '%' THEN 1
         ELSE 2 END,
    p.username
  LIMIT GREATEST(1, LEAST(coalesce(_limit, 25), 25))
$function$;
CREATE OR REPLACE FUNCTION public.security_actor_active()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT auth.uid() IS NOT NULL
    AND EXISTS (SELECT 1 FROM auth.users u WHERE u.id=auth.uid() AND u.deleted_at IS NULL
      AND (u.banned_until IS NULL OR u.banned_until <= now()))
    AND NOT public.is_user_suspended(auth.uid());
$function$;
CREATE OR REPLACE FUNCTION public.security_break_identity_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF TG_OP='INSERT' AND current_user<>(SELECT pg_get_userbyid(relowner) FROM pg_class WHERE oid='public.break_slots'::regclass) THEN
    RAISE EXCEPTION 'Break reservations require protected RPC';
  END IF;
  IF TG_OP='UPDATE' AND (NEW.order_id IS DISTINCT FROM OLD.order_id OR NEW.stream_id IS DISTINCT FROM OLD.stream_id
    OR NEW.buyer_id IS DISTINCT FROM OLD.buyer_id OR NEW.slot_number IS DISTINCT FROM OLD.slot_number OR NEW.amount IS DISTINCT FROM OLD.amount) THEN
    RAISE EXCEPTION 'Break entitlement is immutable';
  END IF;
  RETURN NEW;
END;
$function$;
CREATE OR REPLACE FUNCTION public.set_dispute_review_stage(p_dispute_id uuid, p_stage text, p_note text DEFAULT NULL::text, p_rebook_order_id uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
END $function$;
CREATE OR REPLACE FUNCTION public.spin_collection_wheel(_context_key text, _context_label text DEFAULT NULL::text)
 RETURNS TABLE(slot_id uuid, label text, rarity text, reward_kind text, reward_slug text, credits integer, xp integer, icon text, color text, already_spun boolean, new_balance bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  uid uuid := auth.uid();
  total_w bigint;
  pick bigint;
  chosen public.collection_wheel_slots%ROWTYPE;
  existing public.collection_wheel_spins%ROWTYPE;
  ready_claim public.reward_claims%ROWTYPE;
  bal bigint;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF _context_key IS NULL OR length(_context_key) = 0 THEN RAISE EXCEPTION 'Missing set'; END IF;

  -- one spin per completed set
  SELECT * INTO existing FROM public.collection_wheel_spins
    WHERE user_id = uid AND context_key = _context_key;
  IF existing.id IS NOT NULL THEN
    SELECT balance INTO bal FROM public.credit_wallets WHERE user_id = uid;
    RETURN QUERY SELECT existing.slot_id, existing.label, existing.rarity, existing.reward_kind,
      existing.reward_slug, existing.credits, existing.xp, existing.icon, '#7c7c8a'::text,
      true, COALESCE(bal, 0);
    RETURN;
  END IF;

  -- defense in depth: the set must be marked complete (ready/claimed) before spinning
  SELECT rc.* INTO ready_claim
    FROM public.reward_claims rc
    JOIN public.reward_definitions rd ON rd.id = rc.reward_def_id
   WHERE rc.user_id = uid
     AND rd.slug = 'set_completion'
     AND rc.context_key = _context_key
     AND rc.status IN ('ready_to_claim', 'claimed');
  IF ready_claim.id IS NULL THEN
    RAISE EXCEPTION 'This set is not complete yet';
  END IF;

  -- weighted-random pick from active slots
  SELECT COALESCE(SUM(weight), 0) INTO total_w FROM public.collection_wheel_slots WHERE is_active AND weight > 0;
  IF total_w = 0 THEN RAISE EXCEPTION 'No wheel rewards configured'; END IF;

  pick := floor(random() * total_w)::bigint;
  FOR chosen IN
    SELECT * FROM public.collection_wheel_slots WHERE is_active AND weight > 0 ORDER BY created_at
  LOOP
    IF pick < chosen.weight THEN EXIT; END IF;
    pick := pick - chosen.weight;
  END LOOP;

  -- grant credits
  IF chosen.credits <> 0 THEN
    PERFORM set_config('pullbid.trusted_credit_grant', 'on', true); bal := public.award_credits(chosen.credits::bigint, 'wheel_spin', _context_key, chosen.label);
  ELSE
    SELECT balance INTO bal FROM public.credit_wallets WHERE user_id = uid;
  END IF;

  -- grant XP
  IF chosen.xp > 0 THEN
    PERFORM public.award_xp(chosen.xp, 'wheel_spin', _context_key);
  END IF;

  -- grant cosmetic
  IF chosen.reward_slug IS NOT NULL AND chosen.reward_kind <> 'credits' AND chosen.reward_kind <> 'xp' THEN
    INSERT INTO public.user_rewards (user_id, reward_slug, quantity)
    VALUES (uid, chosen.reward_slug, 1)
    ON CONFLICT (user_id, reward_slug) DO UPDATE
      SET quantity = public.user_rewards.quantity + 1;
  END IF;

  -- log the spin (also enforces one-per-set via UNIQUE)
  INSERT INTO public.collection_wheel_spins (
    user_id, context_key, context_label, slot_id, label, rarity,
    reward_kind, reward_slug, credits, xp, icon
  ) VALUES (
    uid, _context_key, _context_label, chosen.id, chosen.label, chosen.rarity,
    chosen.reward_kind, chosen.reward_slug, chosen.credits, chosen.xp, chosen.icon
  );

  RETURN QUERY SELECT chosen.id, chosen.label, chosen.rarity, chosen.reward_kind,
    chosen.reward_slug, chosen.credits, chosen.xp, chosen.icon, chosen.color,
    false, COALESCE(bal, 0);
END;
$function$;
CREATE OR REPLACE FUNCTION public.store_appearance_public(_seller uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce((select s.published from public.store_appearance s where s.seller_id = _seller and public.store_appearance_allowed(_seller)), '{}'::jsonb)
$function$;
CREATE OR REPLACE FUNCTION public.stream_moderation_log(_stream uuid)
 RETURNS TABLE(at timestamp with time zone, kind text, actor_username text, target_username text, detail text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT (public.is_stream_staff(_stream, auth.uid()) OR public.is_staff_member(auth.uid())) THEN
    RAISE EXCEPTION 'Only the host and moderators can view this log';
  END IF;
  RETURN QUERY
    SELECT a.created_at, a.action, (SELECT p.username FROM public.profiles p WHERE p.id = a.by_user_id), a.target_username,
           CASE WHEN a.expires_at IS NOT NULL THEN 'until ' || to_char(a.expires_at, 'HH24:MI') ELSE NULL END
    FROM public.stream_chat_actions a WHERE a.stream_id = _stream
    UNION ALL
    SELECT e.created_at, 'comment_' || e.event,
           CASE WHEN e.event = 'reported' THEN NULL ELSE (SELECT p.username FROM public.profiles p WHERE p.id = e.actor_id) END,
           (SELECT p.username FROM public.profiles p WHERE p.id = e.author_id),
           CASE WHEN e.event = 'reported' THEN e.reason ELSE NULL END
    FROM public.message_evidence e WHERE e.scope = 'live' AND e.stream_id = _stream
    ORDER BY 1 DESC LIMIT 300;
END $function$;
CREATE OR REPLACE FUNCTION public.suggested_users(_limit integer DEFAULT 12)
 RETURNS TABLE(id uuid, username text, avatar_url text, shop_name text, seller_status text, live_verified boolean, mutual_count bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  WITH me AS (SELECT auth.uid() AS uid),
  my_follows AS (SELECT followee_id FROM public.follows, me WHERE follower_id = me.uid),
  candidates AS (
    SELECT f.followee_id AS suggested_id, count(*) AS mutual_count
    FROM public.follows f
    WHERE f.follower_id IN (SELECT followee_id FROM my_follows)
      AND f.followee_id <> (SELECT uid FROM me)
      AND f.followee_id NOT IN (SELECT followee_id FROM my_follows)
    GROUP BY f.followee_id
  )
  SELECT p.id, p.username, p.avatar_url, p.shop_name, p.seller_status, p.live_verified, c.mutual_count
  FROM candidates c JOIN public.profiles p ON p.id = c.suggested_id
  WHERE auth.uid() IS NOT NULL AND public.social_users_unblocked(p.id)
  ORDER BY c.mutual_count DESC, p.created_at DESC
  LIMIT GREATEST(1, LEAST(_limit, 50))
$function$;
CREATE OR REPLACE FUNCTION public.trade_action(p_trade uuid, p_action text, p_carrier text DEFAULT NULL::text, p_tracking text DEFAULT NULL::text, p_body text DEFAULT NULL::text, p_issue uuid DEFAULT NULL::uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE t record; uid uuid:=auth.uid(); mine text; other text; required_from boolean; required_to boolean; done boolean; u uuid;
BEGIN
IF public.security_actor_active() IS DISTINCT FROM true THEN RAISE EXCEPTION 'Caller is not active'; END IF;
SELECT * INTO t FROM trades WHERE id=p_trade FOR UPDATE;
IF NOT FOUND OR uid IS NULL OR uid NOT IN(t.from_user,t.to_user) THEN RAISE EXCEPTION 'Trade not found or not allowed'; END IF;
mine:=CASE WHEN uid=t.from_user THEN 'from' ELSE 'to' END; other:=CASE WHEN mine='from' THEN 'to' ELSE 'from' END;
IF p_action='accept' THEN
IF uid<>t.to_user OR t.status<>'pending' THEN RAISE EXCEPTION 'Only recipient can accept a pending offer'; END IF;
UPDATE trades SET status='accepted' WHERE id=p_trade;
ELSIF p_action='cancel' THEN
IF t.status NOT IN('pending','accepted') OR t.from_shipped_at IS NOT NULL OR t.to_shipped_at IS NOT NULL OR EXISTS(SELECT 1 FROM trade_issues WHERE trade_id=p_trade AND resolved_at IS NULL) THEN RAISE EXCEPTION 'Cannot cancel a shipped or disputed trade'; END IF;
UPDATE trades SET status='cancelled' WHERE id=p_trade; DELETE FROM trade_card_locks WHERE trade_id=p_trade;
ELSIF p_action IN('ship','receive','issue','resolve_issue') THEN
IF t.status NOT IN('accepted','shipped','delivered') THEN
IF p_action='receive' AND t.status='completed' THEN RETURN t.status; END IF;
RAISE EXCEPTION 'Trade is not active'; END IF;
IF p_action='ship' THEN
IF NOT EXISTS(SELECT 1 FROM trade_items WHERE trade_id=p_trade AND owner_side=mine) THEN RAISE EXCEPTION 'You have no cards to ship'; END IF;
IF length(trim(coalesce(p_carrier,''))) NOT BETWEEN 2 AND 80 OR length(trim(coalesce(p_tracking,''))) NOT BETWEEN 3 AND 120 THEN RAISE EXCEPTION 'Carrier and tracking number required'; END IF;
IF mine='from' THEN UPDATE trades SET from_carrier=trim(p_carrier),from_tracking=trim(p_tracking),from_shipped_at=coalesce(from_shipped_at,now()) WHERE id=p_trade AND to_received_at IS NULL; ELSE UPDATE trades SET to_carrier=trim(p_carrier),to_tracking=trim(p_tracking),to_shipped_at=coalesce(to_shipped_at,now()) WHERE id=p_trade AND from_received_at IS NULL; END IF;
IF NOT FOUND THEN RAISE EXCEPTION 'Shipment already received'; END IF;
ELSIF p_action='receive' THEN
IF NOT EXISTS(SELECT 1 FROM trade_items WHERE trade_id=p_trade AND owner_side=other) OR (mine='from' AND t.to_shipped_at IS NULL) OR (mine='to' AND t.from_shipped_at IS NULL) THEN RAISE EXCEPTION 'Opposite shipment must be sent before receipt'; END IF;
IF mine='from' THEN UPDATE trades SET from_received_at=coalesce(from_received_at,now()) WHERE id=p_trade; ELSE UPDATE trades SET to_received_at=coalesce(to_received_at,now()) WHERE id=p_trade; END IF;
ELSIF p_action='issue' THEN
INSERT INTO trade_issues(trade_id,reporter_id,body) VALUES(p_trade,uid,trim(p_body));
ELSE
UPDATE trade_issues SET resolved_at=coalesce(resolved_at,now()) WHERE id=p_issue AND trade_id=p_trade AND reporter_id=uid;
IF NOT FOUND THEN RAISE EXCEPTION 'Only reporter can resolve their issue'; END IF;
END IF;
SELECT * INTO t FROM trades WHERE id=p_trade;
SELECT EXISTS(SELECT 1 FROM trade_items WHERE trade_id=p_trade AND owner_side='from'),EXISTS(SELECT 1 FROM trade_items WHERE trade_id=p_trade AND owner_side='to') INTO required_from,required_to;
done:=(NOT required_from OR t.to_received_at IS NOT NULL) AND (NOT required_to OR t.from_received_at IS NOT NULL) AND NOT EXISTS(SELECT 1 FROM trade_issues WHERE trade_id=p_trade AND resolved_at IS NULL);
IF done AND (required_from OR required_to) THEN
UPDATE trades SET status='completed',completed_at=now() WHERE id=p_trade;
PERFORM public.trade_transfer_ownership(p_trade);
DELETE FROM trade_card_locks WHERE trade_id=p_trade;
FOREACH u IN ARRAY ARRAY[t.from_user,t.to_user] LOOP
PERFORM grant_user_xp(u,75,'trade:completed',p_trade::text); PERFORM unlock_achievement(u,'first_trade');
IF (SELECT count(*) FROM trades WHERE status='completed' AND u IN(from_user,to_user))>=25 THEN PERFORM unlock_achievement(u,'trade_master'); END IF;
END LOOP;
ELSIF (NOT required_from OR t.from_shipped_at IS NOT NULL) AND (NOT required_to OR t.to_shipped_at IS NOT NULL) AND (required_from OR required_to) THEN UPDATE trades SET status='shipped' WHERE id=p_trade;
END IF;
ELSE RAISE EXCEPTION 'Unknown trade action'; END IF;
RETURN (SELECT status FROM trades WHERE id=p_trade);
END $function$;
CREATE OR REPLACE FUNCTION public.trending_sellers(_limit integer DEFAULT 12)
 RETURNS TABLE(id uuid, username text, avatar_url text, shop_name text, seller_status text, live_verified boolean, follower_count bigint, recent_sales bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT p.id, p.username, p.avatar_url, p.shop_name, p.seller_status, p.live_verified,
    COALESCE((SELECT count(*) FROM public.follows f WHERE f.followee_id = p.id), 0) AS follower_count,
    COALESCE((SELECT count(*) FROM public.orders o WHERE o.seller_id = p.id AND o.payment_status='paid' AND o.created_at > now() - interval '30 days'), 0) AS recent_sales
  FROM public.profiles p
  WHERE p.seller_status = 'approved' AND public.social_users_unblocked(p.id)
  ORDER BY recent_sales DESC, follower_count DESC, p.created_at DESC
  LIMIT GREATEST(1, LEAST(_limit, 50))
$function$;

-- ===== who may run the functions =====
REVOKE ALL ON FUNCTION account_is_deactivated(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION account_is_deactivated(uuid) TO anon, authenticated, service_role;
REVOKE ALL ON FUNCTION sweep_stuck_auctions() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION sweep_stuck_auctions() TO anon, authenticated, service_role;

-- ===== constraints on existing tables =====
ALTER TABLE public.account_holds DROP CONSTRAINT IF EXISTS account_holds_balance_nonnegative;
ALTER TABLE public.member_synced_state DROP CONSTRAINT IF EXISTS member_synced_state_kind;
ALTER TABLE public.member_synced_state ADD CONSTRAINT member_synced_state_kind CHECK ((kind = ANY (ARRAY['home_layout'::text, 'nav_layout'::text, 'saved_collections'::text, 'recent_searches'::text, 'activity'::text])));

-- ===== lookups on existing tables =====

-- ===== row security switches on existing tables =====

-- ===== steps (triggers) on existing tables =====
DROP TRIGGER IF EXISTS storage_media_binding ON public.communities;
DROP TRIGGER IF EXISTS storage_media_binding ON public.community_posts;
DROP TRIGGER IF EXISTS tester_pair_guard ON public.direct_messages;
DROP TRIGGER IF EXISTS a_case_staff_code ON public.disputes;
DROP TRIGGER IF EXISTS tester_pair_guard ON public.follows;
DROP TRIGGER IF EXISTS tester_pair_guard ON public.listing_bids;
DROP TRIGGER IF EXISTS listing_review_independence_guard ON public.listing_moderation_checks;
DROP TRIGGER IF EXISTS listing_moderation_publication_guard ON public.listings;
DROP TRIGGER IF EXISTS storage_media_binding ON public.listings;
DROP TRIGGER IF EXISTS tester_pair_guard ON public.live_bids;
DROP TRIGGER IF EXISTS a1_live_streams_real_clock ON public.live_streams;
DROP TRIGGER IF EXISTS live_show_paid_boost_guard ON public.live_streams;
DROP TRIGGER IF EXISTS storage_media_binding ON public.live_streams;
DROP TRIGGER IF EXISTS message_requests_identity_guard ON public.message_requests;
DROP TRIGGER IF EXISTS tester_pair_guard ON public.message_requests;
DROP TRIGGER IF EXISTS a_case_staff_code ON public.moderation_reports;
DROP TRIGGER IF EXISTS tester_pair_guard ON public.offers;
DROP TRIGGER IF EXISTS safe_exit_after_handover ON public.order_pickup_handoffs;
DROP TRIGGER IF EXISTS orders_enforce_listing_fulfillment ON public.orders;
DROP TRIGGER IF EXISTS pb_hub_phase2_order_gate ON public.orders;
DROP TRIGGER IF EXISTS storage_media_binding ON public.orders;
DROP TRIGGER IF EXISTS tester_pair_guard ON public.orders;
DROP TRIGGER IF EXISTS storage_media_binding ON public.posts;
DROP TRIGGER IF EXISTS a_profile_sensitive_staff_code_guard ON public.profiles;
DROP TRIGGER IF EXISTS storage_media_binding ON public.profiles;
DROP TRIGGER IF EXISTS trg_profiles_propagate_avatar ON public.profiles;
DROP TRIGGER IF EXISTS storage_media_binding ON public.scheduled_shows;
DROP TRIGGER IF EXISTS tester_pair_guard ON public.trades;
DROP TRIGGER IF EXISTS storage_media_binding ON public.tutorials;
DROP TRIGGER IF EXISTS storage_media_binding ON public.vault_cards;
DROP TRIGGER IF EXISTS tester_pair_guard ON public.vault_offers;

-- ===== access rules on existing tables =====
DROP POLICY IF EXISTS "Tester activity is isolated (created_by)" ON public.ai_hype_posts;
DROP POLICY IF EXISTS "Tester activity is isolated (user_id)" ON public.arena_badges;
DROP POLICY IF EXISTS "Tester activity is isolated (user_id)" ON public.arena_feed_comments;
DROP POLICY IF EXISTS "Tester activity is isolated (user_id)" ON public.arena_feed_likes;
DROP POLICY IF EXISTS "Tester activity is isolated (user_id)" ON public.arena_feed_posts;
DROP POLICY IF EXISTS "Tester activity is isolated (host_id)" ON public.auction_queue;
DROP POLICY IF EXISTS beta_account_access ON public.chat_group_members;
DROP POLICY IF EXISTS beta_account_access ON public.chat_group_messages;
DROP POLICY IF EXISTS beta_account_access ON public.chat_group_privacy;
DROP POLICY IF EXISTS beta_account_access ON public.chat_group_reactions;
DROP POLICY IF EXISTS beta_account_access ON public.chat_groups;
DROP POLICY IF EXISTS "Tester activity is isolated (user_id)" ON public.chat_messages;
DROP POLICY IF EXISTS "Tester activity is isolated (user_id)" ON public.community_comments;
DROP POLICY IF EXISTS "Tester activity is isolated (user_id)" ON public.community_posts;
DROP POLICY IF EXISTS beta_account_access ON public.direct_messages;
DROP POLICY IF EXISTS beta_account_access ON public.dm_conversation_settings;
DROP POLICY IF EXISTS "Tester activity is isolated (seller_id)" ON public.giveaways;
DROP POLICY IF EXISTS "Tester activity is isolated (user_id)" ON public.graded_cards;
DROP POLICY IF EXISTS "Tester activity is isolated (user_id)" ON public.listing_bids;
DROP POLICY IF EXISTS "Tester activity is isolated (seller_id)" ON public.listing_boosts;
DROP POLICY IF EXISTS "PB Hub Phase 2 member visibility" ON public.listings;
DROP POLICY IF EXISTS "PB Hub Phase 2 visitor visibility" ON public.listings;
DROP POLICY IF EXISTS "Tester activity is isolated (seller_id)" ON public.listings;
DROP POLICY IF EXISTS "Tester activity is isolated (bidder_id)" ON public.live_bids;
DROP POLICY IF EXISTS "Tester activity is isolated (seller_id)" ON public.live_streams;
DROP POLICY IF EXISTS beta_account_access ON public.message_hidden_for_me;
DROP POLICY IF EXISTS beta_account_access ON public.message_reactions;
DROP POLICY IF EXISTS beta_account_access ON public.message_requests;
DROP POLICY IF EXISTS "Tester activity is isolated (user_id)" ON public.post_comments;
DROP POLICY IF EXISTS "Tester activity is isolated (user_id)" ON public.post_reactions;
DROP POLICY IF EXISTS "PB Hub Phase 2 feed visibility" ON public.posts;
DROP POLICY IF EXISTS "Tester activity is isolated (user_id)" ON public.posts;
DROP POLICY IF EXISTS "Tester activity is isolated (bidder_id)" ON public.prebids;
DROP POLICY IF EXISTS "Tester activity is isolated (author_id)" ON public.review_responses;
DROP POLICY IF EXISTS "Tester activity is isolated (seller_id)" ON public.scheduled_shows;
DROP POLICY IF EXISTS "Tester activity is isolated (seller_id)" ON public.seller_badge_status;
DROP POLICY IF EXISTS "Tester activity is isolated (buyer_id)" ON public.seller_reviews;
DROP POLICY IF EXISTS "Tester activity is isolated (seller_id)" ON public.seller_reviews;
DROP POLICY IF EXISTS "Tester activity is isolated (seller_id)" ON public.spin_wheels;
DROP POLICY IF EXISTS "Tester activity is isolated (seller_id)" ON public.store_coupons;
DROP POLICY IF EXISTS "Tester activity is isolated (seller_id)" ON public.store_layout_ratings;
DROP POLICY IF EXISTS "Tester activity is isolated (user_id)" ON public.stories;
DROP POLICY IF EXISTS "Tester activity is isolated (user_id)" ON public.story_highlights;
DROP POLICY IF EXISTS "Tester activity is isolated (user_id)" ON public.story_reactions;
DROP POLICY IF EXISTS "Tester activity is isolated (user_id)" ON public.stream_reactions;
DROP POLICY IF EXISTS "Tester activity is isolated (seller_id)" ON public.stream_shoutouts;
DROP POLICY IF EXISTS "Tester activity is isolated (user_id)" ON public.user_progression;
DROP POLICY IF EXISTS "Staff code required to change suspensions" ON public.user_suspensions;
DROP POLICY IF EXISTS "Staff code required to create suspensions" ON public.user_suspensions;
DROP POLICY IF EXISTS "Tester activity is isolated (user_id)" ON public.vault_cards;
DROP POLICY IF EXISTS "PB Smart Scan evidence is server only" ON storage.objects;
DROP POLICY IF EXISTS "Pickup selfies are server-only" ON storage.objects;
DROP POLICY IF EXISTS "Private image uploader reads" ON storage.objects;
DROP POLICY IF EXISTS "Vault and order media require delivery checks" ON storage.objects;
DROP POLICY IF EXISTS "Staff insert holds" ON public.account_holds;
DROP POLICY IF EXISTS "Admins manage beta invites" ON public.beta_invites;
DROP POLICY IF EXISTS p_assignments_select ON public.dispute_appeal_assignments;
DROP POLICY IF EXISTS p_appeal_decisions_select ON public.dispute_appeal_decisions;
DROP POLICY IF EXISTS p_appeals_select ON public.dispute_appeals;
DROP POLICY IF EXISTS p_closures_select ON public.dispute_closure_events;
DROP POLICY IF EXISTS p_decisions_select ON public.dispute_initial_decisions;
DROP POLICY IF EXISTS p_notes_staff_select ON public.dispute_internal_notes;
DROP POLICY IF EXISTS p_findings_select ON public.dispute_investigation_findings;
DROP POLICY IF EXISTS p_reopenings_select ON public.dispute_reopening_events;
DROP POLICY IF EXISTS p_disputes_select ON public.disputes;
DROP POLICY IF EXISTS "staff view fraud" ON public.fraud_flags;
DROP POLICY IF EXISTS "Admins manage evidence" ON public.moderation_evidence;
DROP POLICY IF EXISTS "Admins manage reports" ON public.moderation_reports;
DROP POLICY IF EXISTS "Admins view all orders" ON public.orders;
DROP POLICY IF EXISTS "Order participants view" ON public.orders;
DROP POLICY IF EXISTS "Deactivated accounts are hidden from visitors" ON public.posts;
DROP POLICY IF EXISTS "Deactivated accounts are hidden" ON public.posts;
DROP POLICY IF EXISTS "Admins read profiles" ON public.profiles;
DROP POLICY IF EXISTS "Owner reads staff private access log" ON public.staff_private_access_log;
DROP POLICY IF EXISTS "Deactivated accounts are hidden from visitors" ON public.stories;
DROP POLICY IF EXISTS "Deactivated accounts are hidden" ON public.stories;
DROP POLICY IF EXISTS "Reporter and staff view reports" ON public.user_reports;
DROP POLICY IF EXISTS "Staff update reports" ON public.user_reports;
DROP POLICY IF EXISTS "Privileged view all roles" ON public.user_roles;
DROP POLICY IF EXISTS "Users view own roles" ON public.user_roles;
DROP POLICY IF EXISTS "User views own suspension" ON public.user_suspensions;
CREATE POLICY "Staff insert holds" ON public.account_holds AS PERMISSIVE FOR INSERT TO public WITH CHECK ((has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'owner'::app_role) OR has_role(auth.uid(), 'moderator'::app_role) OR has_role(auth.uid(), 'support'::app_role)));
CREATE POLICY "Admins manage beta invites" ON public.beta_invites AS PERMISSIVE FOR ALL TO authenticated USING ((has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'owner'::app_role))) WITH CHECK ((has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'owner'::app_role)));
CREATE POLICY p_assignments_select ON public.dispute_appeal_assignments AS PERMISSIVE FOR SELECT TO authenticated USING ((has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'owner'::app_role)));
CREATE POLICY p_appeal_decisions_select ON public.dispute_appeal_decisions AS PERMISSIVE FOR SELECT TO authenticated USING ((has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'owner'::app_role) OR (EXISTS ( SELECT 1
   FROM dispute_appeals a
  WHERE ((a.id = dispute_appeal_decisions.appeal_id) AND (a.appellant_id = auth.uid()))))));
CREATE POLICY p_appeals_select ON public.dispute_appeals AS PERMISSIVE FOR SELECT TO authenticated USING ((has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'owner'::app_role) OR (appellant_id = auth.uid())));
CREATE POLICY p_closures_select ON public.dispute_closure_events AS PERMISSIVE FOR SELECT TO authenticated USING ((has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'owner'::app_role) OR (EXISTS ( SELECT 1
   FROM disputes d
  WHERE ((d.id = dispute_closure_events.dispute_id) AND ((d.buyer_id = auth.uid()) OR (d.seller_id = auth.uid())))))));
CREATE POLICY p_decisions_select ON public.dispute_initial_decisions AS PERMISSIVE FOR SELECT TO authenticated USING ((has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'owner'::app_role) OR (EXISTS ( SELECT 1
   FROM disputes d
  WHERE ((d.id = dispute_initial_decisions.dispute_id) AND ((d.buyer_id = auth.uid()) OR (d.seller_id = auth.uid())))))));
CREATE POLICY p_notes_staff_select ON public.dispute_internal_notes AS PERMISSIVE FOR SELECT TO authenticated USING ((has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'owner'::app_role)));
CREATE POLICY p_findings_select ON public.dispute_investigation_findings AS PERMISSIVE FOR SELECT TO authenticated USING ((has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'owner'::app_role)));
CREATE POLICY p_reopenings_select ON public.dispute_reopening_events AS PERMISSIVE FOR SELECT TO authenticated USING ((has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'owner'::app_role) OR (EXISTS ( SELECT 1
   FROM disputes d
  WHERE ((d.id = dispute_reopening_events.dispute_id) AND ((d.buyer_id = auth.uid()) OR (d.seller_id = auth.uid())))))));
CREATE POLICY p_disputes_select ON public.disputes AS PERMISSIVE FOR SELECT TO authenticated USING ((has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'owner'::app_role) OR (buyer_id = auth.uid()) OR (seller_id = auth.uid())));
CREATE POLICY "staff view fraud" ON public.fraud_flags AS PERMISSIVE FOR SELECT TO authenticated USING ((has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'owner'::app_role) OR has_role(auth.uid(), 'moderator'::app_role) OR has_role(auth.uid(), 'support'::app_role)));
CREATE POLICY "Admins manage evidence" ON public.moderation_evidence AS PERMISSIVE FOR ALL TO public USING ((has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'owner'::app_role) OR has_role(auth.uid(), 'moderator'::app_role))) WITH CHECK ((has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'owner'::app_role) OR has_role(auth.uid(), 'moderator'::app_role)));
CREATE POLICY "Admins manage reports" ON public.moderation_reports AS PERMISSIVE FOR ALL TO public USING ((has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'owner'::app_role) OR has_role(auth.uid(), 'moderator'::app_role))) WITH CHECK ((has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'owner'::app_role) OR has_role(auth.uid(), 'moderator'::app_role)));
CREATE POLICY "Admins view all orders" ON public.orders AS PERMISSIVE FOR SELECT TO public USING ((has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'owner'::app_role)));
CREATE POLICY "Order participants view" ON public.orders AS PERMISSIVE FOR SELECT TO public USING (((auth.uid() = buyer_id) OR (auth.uid() = seller_id)));
CREATE POLICY "Deactivated accounts are hidden from visitors" ON public.posts AS RESTRICTIVE FOR SELECT TO anon USING ((NOT account_is_deactivated(user_id)));
CREATE POLICY "Deactivated accounts are hidden" ON public.posts AS RESTRICTIVE FOR SELECT TO authenticated USING (((user_id = ( SELECT auth.uid() AS uid)) OR (NOT account_is_deactivated(user_id)) OR has_role(( SELECT auth.uid() AS uid), 'admin'::app_role) OR has_role(( SELECT auth.uid() AS uid), 'owner'::app_role)));
CREATE POLICY "Admins read profiles" ON public.profiles AS PERMISSIVE FOR SELECT TO public USING ((has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'owner'::app_role)));
CREATE POLICY "Owner reads staff private access log" ON public.staff_private_access_log AS PERMISSIVE FOR SELECT TO authenticated USING (has_role(auth.uid(), 'owner'::app_role));
CREATE POLICY "Deactivated accounts are hidden from visitors" ON public.stories AS RESTRICTIVE FOR SELECT TO anon USING ((NOT account_is_deactivated(user_id)));
CREATE POLICY "Deactivated accounts are hidden" ON public.stories AS RESTRICTIVE FOR SELECT TO authenticated USING (((user_id = ( SELECT auth.uid() AS uid)) OR (NOT account_is_deactivated(user_id)) OR has_role(( SELECT auth.uid() AS uid), 'admin'::app_role) OR has_role(( SELECT auth.uid() AS uid), 'owner'::app_role)));
CREATE POLICY "Reporter and staff view reports" ON public.user_reports AS PERMISSIVE FOR SELECT TO authenticated USING (((auth.uid() = reporter_id) OR has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'owner'::app_role) OR has_role(auth.uid(), 'moderator'::app_role)));
CREATE POLICY "Staff update reports" ON public.user_reports AS PERMISSIVE FOR UPDATE TO authenticated USING ((has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'owner'::app_role) OR has_role(auth.uid(), 'moderator'::app_role))) WITH CHECK ((has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'owner'::app_role) OR has_role(auth.uid(), 'moderator'::app_role)));
CREATE POLICY "Privileged view all roles" ON public.user_roles AS PERMISSIVE FOR SELECT TO public USING ((has_role(auth.uid(), 'owner'::app_role) OR has_role(auth.uid(), 'admin'::app_role)));
CREATE POLICY "Users view own roles" ON public.user_roles AS PERMISSIVE FOR SELECT TO public USING (((auth.uid() = user_id) OR has_role(auth.uid(), 'admin'::app_role)));
CREATE POLICY "User views own suspension" ON public.user_suspensions AS PERMISSIVE FOR SELECT TO public USING (((auth.uid() = user_id) OR has_role(auth.uid(), 'admin'::app_role)));
CREATE POLICY "Host updates break slots" ON public.break_slots AS PERMISSIVE FOR UPDATE TO public USING ((EXISTS ( SELECT 1
   FROM live_streams ls
  WHERE ((ls.id = break_slots.stream_id) AND (ls.seller_id = auth.uid())))));
CREATE POLICY "Signed-in members read the group size setting" ON public.chat_group_config AS PERMISSIVE FOR SELECT TO authenticated USING ((auth.uid() IS NOT NULL));
CREATE POLICY "graded cards owner delete" ON public.graded_cards AS PERMISSIVE FOR DELETE TO public USING (((auth.uid() = user_id) OR has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'owner'::app_role)));
CREATE POLICY "graded cards owner insert" ON public.graded_cards AS PERMISSIVE FOR INSERT TO public WITH CHECK ((auth.uid() = user_id));
CREATE POLICY "graded cards owner update" ON public.graded_cards AS PERMISSIVE FOR UPDATE TO public USING ((auth.uid() = user_id)) WITH CHECK ((auth.uid() = user_id));
CREATE POLICY "Signed-in members read live-show boost allowance" ON public.live_show_boost_settings AS PERMISSIVE FOR SELECT TO authenticated USING ((( SELECT auth.uid() AS uid) IS NOT NULL));
CREATE POLICY "Users update own combo streaks" ON public.user_combo_streaks AS PERMISSIVE FOR ALL TO authenticated USING ((user_id = auth.uid())) WITH CHECK ((user_id = auth.uid()));

-- ===== table access for browsers =====
REVOKE ALL ON TABLE public.chat_group_config FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.chat_group_config TO authenticated;
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.chat_group_config TO service_role;
REVOKE ALL ON TABLE public.graded_cards FROM PUBLIC, anon, authenticated;
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.graded_cards TO anon;
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.graded_cards TO authenticated;
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.graded_cards TO service_role;
REVOKE ALL ON TABLE public.live_show_boost_settings FROM PUBLIC, anon, authenticated;
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.live_show_boost_settings TO anon;
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.live_show_boost_settings TO authenticated;
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.live_show_boost_settings TO service_role;

-- ===== live updates =====

-- ===== descriptions =====

