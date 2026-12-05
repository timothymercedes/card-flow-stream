-- CANDIDATE. Shared-database security change: needs owner approval. Isolated run: bash release-candidates/profile-self-approval/run.sh
-- Found Dec 5 2026 (audit, live test with a temporary member): a member could change protected fields on their OWN account row,
-- e.g. seller_status = 'approved', verification_status = 'verified', stripe_account_id, balance_cents, is_demo.
-- Cause: the guard trigger ran as SECURITY DEFINER, so current_user inside it was always the function owner and the
-- "trusted caller" branch let every request through. It now runs as the caller: only direct writes by visitors and members are
-- restricted; the service role and database-owner functions (the app's server code and approved RPCs) pass, as do admin/owner edits.
CREATE OR REPLACE FUNCTION public.prevent_profile_privilege_escalation()
 RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path TO 'public' AS $function$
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
