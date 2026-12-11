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
CREATE OR REPLACE FUNCTION public.assert_platform_revenue_traceable()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.kind IN ('shipping_margin','marketplace_commission','intl_processing_fee','stripe_processing_fee','sales_tax_collected','sales_tax_refund')
     AND NEW.order_id IS NULL THEN
    RAISE EXCEPTION 'platform_revenue.% requires order_id', NEW.kind;
  END IF;
  RETURN NEW;
END;
$function$
;
