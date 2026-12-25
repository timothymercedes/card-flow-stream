-- Repair only the three Owner controls; no rows, privileges or switches change.

CREATE OR REPLACE FUNCTION public.owner_set_bazaar_live_payments(_on boolean, _note text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'owner'::public.app_role) THEN RAISE EXCEPTION 'Only the Owner can open or close PB Bazaar payments'; END IF;
  IF NOT public.staff_code_unlocked() THEN RAISE EXCEPTION 'Enter your staff authorization code to continue'; END IF;
  IF _on IS NULL THEN RAISE EXCEPTION 'Choose on or off'; END IF;
  IF length(btrim(COALESCE(_note, ''))) < 10 THEN RAISE EXCEPTION 'Write a note of at least 10 characters'; END IF;
  UPDATE public.bazaar_payment_release SET live_enabled = _on, updated_by = auth.uid(), updated_at = now() WHERE id = true;
  INSERT INTO public.bazaar_payment_release_history(live_enabled, note, changed_by) VALUES (_on, btrim(_note), auth.uid());
  RETURN _on;
END $$;

CREATE OR REPLACE FUNCTION public.owner_set_pickup_release(_what text, _on boolean, _note text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'owner'::public.app_role) THEN RAISE EXCEPTION 'Only the Owner can open or close Local Pickup payments and ID checks'; END IF;
  IF NOT public.staff_code_unlocked() THEN RAISE EXCEPTION 'Enter your staff authorization code to continue'; END IF;
  IF _what IS NULL OR _what NOT IN ('payments', 'id_checks') THEN RAISE EXCEPTION 'Choose payments or ID checks'; END IF;
  IF _on IS NULL THEN RAISE EXCEPTION 'Choose on or off'; END IF;
  IF length(btrim(COALESCE(_note, ''))) < 10 THEN RAISE EXCEPTION 'Write a note of at least 10 characters'; END IF;
  IF _what = 'payments' THEN UPDATE public.pickup_payment_release SET live_payments_enabled = _on, updated_by = auth.uid(), updated_at = now() WHERE id = true;
  ELSE UPDATE public.pickup_payment_release SET paid_id_checks_enabled = _on, updated_by = auth.uid(), updated_at = now() WHERE id = true; END IF;
  INSERT INTO public.pickup_payment_release_history(what, value, note, changed_by) VALUES (_what, CASE WHEN _on THEN 'on' ELSE 'off' END, btrim(_note), auth.uid());
  RETURN _on;
END $$;

CREATE OR REPLACE FUNCTION public.owner_set_pickup_id_check_limit(_limit integer, _note text) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'owner'::public.app_role) THEN RAISE EXCEPTION 'Only the Owner can open or close Local Pickup payments and ID checks'; END IF;
  IF NOT public.staff_code_unlocked() THEN RAISE EXCEPTION 'Enter your staff authorization code to continue'; END IF;
  IF _limit IS NULL OR _limit < 1 OR _limit > 10 THEN RAISE EXCEPTION 'The limit must be between 1 and 10'; END IF;
  IF length(btrim(COALESCE(_note, ''))) < 10 THEN RAISE EXCEPTION 'Write a note of at least 10 characters'; END IF;
  UPDATE public.pickup_payment_release SET id_check_limit_30d = _limit, updated_by = auth.uid(), updated_at = now() WHERE id = true;
  INSERT INTO public.pickup_payment_release_history(what, value, note, changed_by) VALUES ('id_check_limit', _limit::text, btrim(_note), auth.uid());
  RETURN _limit;
END $$;
