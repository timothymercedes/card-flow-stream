-- Live definition of the withdrawal request (unchanged by the migration); it reads compute_platform_available().
CREATE OR REPLACE FUNCTION public.request_platform_payout(_amount_cents bigint, _destination text, _notes text DEFAULT NULL::text)
 RETURNS platform_payouts
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _row platform_payouts;
  _avail bigint;
BEGIN
  PERFORM _assert_owner();
  IF _destination NOT IN ('platform_bank','owner_personal') THEN
    RAISE EXCEPTION 'invalid destination';
  END IF;
  IF _amount_cents IS NULL OR _amount_cents <= 0 THEN
    RAISE EXCEPTION 'invalid amount';
  END IF;

  SELECT available_cents INTO _avail FROM compute_platform_available();
  IF _amount_cents > _avail THEN
    RAISE EXCEPTION 'amount exceeds available platform balance';
  END IF;

  INSERT INTO platform_payouts (requested_by, amount_cents, destination, notes)
  VALUES (auth.uid(), _amount_cents, _destination, _notes)
  RETURNING * INTO _row;

  RETURN _row;
END;
$function$;
GRANT EXECUTE ON FUNCTION public.compute_platform_available() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.admin_revenue_by_period(text, timestamptz, timestamptz) TO authenticated, service_role;
