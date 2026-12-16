-- Restores the three earlier steps exactly and removes the new entry points. Keeps every record and both new columns.
-- NOTE: this reopens the overdraw gap; use only if the repair itself misbehaves.
DROP TRIGGER IF EXISTS trg_payout_requests_guard ON public.payout_requests;
DROP FUNCTION IF EXISTS public.payout_requests_guard();
DROP FUNCTION IF EXISTS public.seller_request_withdrawal(uuid, integer, text);
DROP FUNCTION IF EXISTS public.claim_payout(uuid);
DROP FUNCTION IF EXISTS public.reverse_completed_payout(uuid, text);
CREATE OR REPLACE FUNCTION public.assert_payout_within_available_balance()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_available bigint;
  v_unscanned_count int;
  v_active_hold int;
BEGIN
  -- Block if active account hold
  SELECT COUNT(*) INTO v_active_hold
  FROM public.account_holds
  WHERE user_id = NEW.user_id AND status = 'active';
  IF v_active_hold > 0 THEN
    RAISE EXCEPTION 'Payouts are paused: your account has an active hold. Contact support.';
  END IF;

  -- Block if any label-created order over 5 days without scan
  SELECT COUNT(*) INTO v_unscanned_count
  FROM public.orders
  WHERE seller_id = NEW.user_id
    AND shipping_status = 'label_created'
    AND first_scan_at IS NULL
    AND label_purchased_at < now() - interval '5 days';
  IF v_unscanned_count > 0 THEN
    RAISE EXCEPTION 'You have % shipment(s) where the carrier never scanned the label. Drop them off or void them before requesting payout.', v_unscanned_count;
  END IF;

  -- Check available balance
  SELECT COALESCE(available_cents, 0) INTO v_available
  FROM public.v_seller_available_balance
  WHERE seller_id = NEW.user_id;

  IF NEW.amount_cents > COALESCE(v_available, 0) THEN
    RAISE EXCEPTION 'Requested % cents exceeds available balance % cents. Funds are held until carrier confirmation.', NEW.amount_cents, COALESCE(v_available,0);
  END IF;

  RETURN NEW;
END$function$

;
CREATE OR REPLACE FUNCTION public.complete_payout(_id uuid, _transfer_id text)
 RETURNS payout_requests
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _row public.payout_requests; BEGIN
  UPDATE public.payout_requests SET status='completed', stripe_transfer_id=_transfer_id,
    completed_at=now(), updated_at=now() WHERE id=_id RETURNING * INTO _row;
  RETURN _row;
END $function$

;
CREATE OR REPLACE FUNCTION public.fail_payout(_id uuid, _reason text)
 RETURNS payout_requests
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _row public.payout_requests; BEGIN
  UPDATE public.payout_requests SET status='failed', failure_reason=_reason, updated_at=now()
   WHERE id=_id RETURNING * INTO _row;
  RETURN _row;
END $function$

;
