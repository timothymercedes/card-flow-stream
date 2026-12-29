CREATE OR REPLACE FUNCTION public.account_investigations_before()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  NEW.updated_at := now();
  IF NEW.status NOT IN ('active','closed') THEN RAISE EXCEPTION 'Invalid investigation status'; END IF;
  IF NEW.status = 'closed' AND (TG_OP = 'INSERT' OR OLD.status = 'active') THEN
    NEW.closed_at := COALESCE(NEW.closed_at, now());
    NEW.closed_by := COALESCE(NEW.closed_by, auth.uid());
    NEW.earliest_permitted_change_at := COALESCE(NEW.earliest_permitted_change_at, NEW.closed_at + interval '60 days');
  END IF;
  IF TG_OP = 'INSERT' THEN NEW.opened_by := COALESCE(NEW.opened_by, auth.uid()); END IF;
  RETURN NEW;
END $function$;
