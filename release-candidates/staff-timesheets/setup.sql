-- Rehearsal-only helpers. Never part of the candidate and never run anywhere but the throwaway database.
CREATE FUNCTION public.c(_uid text) RETURNS jsonb LANGUAGE sql AS $$ SELECT jsonb_build_object('role', 'authenticated', 'sub', _uid) $$;
CREATE FUNCTION public.tc(_name text, _claims jsonb, _sql text, _expect text) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE got text;
BEGIN
  PERFORM set_config('request.jwt.claims', _claims::text, true);
  EXECUTE format('SET LOCAL ROLE %I', coalesce(_claims->>'role', 'anon'));
  BEGIN EXECUTE _sql INTO got; got := coalesce(got, 'null'); EXCEPTION WHEN OTHERS THEN got := 'ERROR: ' || SQLERRM; END;
  RESET ROLE;
  INSERT INTO public.t_results(name, ok) VALUES (_name || ' -> ' || left(got, 110), got LIKE _expect);
END $f$;
-- The rehearsal's own hand on the clock (moving recorded times into the past needs the guards switched off,
-- which only the rehearsal's superuser can do; the scenarios prove nobody else can).
CREATE FUNCTION public.t_admin(_sql text) RETURNS text LANGUAGE plpgsql SECURITY DEFINER AS $f$
DECLARE got text; BEGIN PERFORM set_config('session_replication_role', 'replica', true); EXECUTE _sql INTO got; RETURN coalesce(got, 'null'); END $f$;
CREATE FUNCTION public.ta(_name text, _sql text, _expect text) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE got text;
BEGIN
  BEGIN got := public.t_admin(_sql); EXCEPTION WHEN OTHERS THEN got := 'ERROR: ' || SQLERRM; END;
  INSERT INTO public.t_results(name, ok) VALUES (_name || ' -> ' || left(got, 110), got LIKE _expect);
END $f$;
