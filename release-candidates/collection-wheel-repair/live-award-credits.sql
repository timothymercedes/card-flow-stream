CREATE OR REPLACE FUNCTION public.award_credits(_amount bigint, _source text DEFAULT 'reward_claim'::text, _ref_id text DEFAULT NULL::text, _description text DEFAULT NULL::text)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _uid uuid := auth.uid();
  _new_balance bigint;
  _grant text := current_setting('pullbid.trusted_credit_grant', true);
BEGIN
  PERFORM set_config('pullbid.trusted_credit_grant', '', true);
  IF _grant IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'Credits can only be granted by verified reward paths' USING ERRCODE = '42501';
  END IF;
  IF _uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF _source NOT IN ('reward_claim','wheel_spin') OR _amount <= 0 OR _amount > 100000 THEN
    RAISE EXCEPTION 'Invalid credit grant' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.credit_wallets (user_id, balance, lifetime_earned, lifetime_spent)
  VALUES (_uid, _amount, _amount, 0)
  ON CONFLICT (user_id) DO UPDATE SET
    balance = public.credit_wallets.balance + _amount,
    lifetime_earned = public.credit_wallets.lifetime_earned + _amount,
    updated_at = now()
  RETURNING balance INTO _new_balance;
  INSERT INTO public.credit_transactions (user_id, amount, balance_after, source, ref_id, description)
  VALUES (_uid, _amount, _new_balance, _source, _ref_id, _description);
  RETURN _new_balance;
END
$function$
;
