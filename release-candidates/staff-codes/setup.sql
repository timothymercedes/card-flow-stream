-- Rehearsal-only helpers. Never part of the candidate and never run anywhere but the throwaway database.
-- The live database already has pgcrypto in "extensions". The snapshot harness has a stand-in there that other
-- objects depend on, so the real pgcrypto is installed beside it and reached through the same two names.
CREATE SCHEMA pgc; CREATE EXTENSION pgcrypto SCHEMA pgc; GRANT USAGE ON SCHEMA pgc TO PUBLIC;
CREATE FUNCTION extensions.crypt(text, text) RETURNS text LANGUAGE sql IMMUTABLE STRICT AS $$ SELECT pgc.crypt($1, $2) $$;
CREATE FUNCTION extensions.gen_salt(text, integer) RETURNS text LANGUAGE sql VOLATILE STRICT AS $$ SELECT pgc.gen_salt($1, $2) $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA extensions TO PUBLIC;
-- Sign-in claims the way the hosted API supplies them: account, session, two-step level and when it was confirmed.
CREATE FUNCTION public.c(_uid text, _sid text, _aal text DEFAULT 'aal2', _totp_age integer DEFAULT 30) RETURNS jsonb LANGUAGE sql AS $$
  SELECT jsonb_strip_nulls(jsonb_build_object('role', 'authenticated', 'sub', _uid, 'session_id', _sid, 'aal', _aal,
    'amr', CASE WHEN _aal = 'aal2' THEN jsonb_build_array(jsonb_build_object('method', 'password', 'timestamp', extract(epoch FROM now())::bigint - 5000),
                                                         jsonb_build_object('method', 'totp', 'timestamp', extract(epoch FROM now())::bigint - _totp_age))
                ELSE jsonb_build_array(jsonb_build_object('method', 'password', 'timestamp', extract(epoch FROM now())::bigint - 100)) END)) $$;
CREATE FUNCTION public.tc(_name text, _claims jsonb, _sql text, _expect text) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE got text;
BEGIN
  PERFORM set_config('request.jwt.claims', _claims::text, true);
  EXECUTE format('SET LOCAL ROLE %I', coalesce(_claims->>'role', 'anon'));
  BEGIN EXECUTE _sql INTO got; got := coalesce(got, 'null'); EXCEPTION WHEN OTHERS THEN got := 'ERROR: ' || SQLERRM; END;
  RESET ROLE;
  INSERT INTO public.t_results(name, ok) VALUES (_name || ' -> ' || left(got, 110), got LIKE _expect);
END $f$;
-- The rehearsal's own hand on the clock and on role changes (what the Owner's role tools do in the app).
CREATE FUNCTION public.t_admin(_sql text) RETURNS text LANGUAGE plpgsql SECURITY DEFINER AS $f$
DECLARE got text; BEGIN EXECUTE _sql INTO got; RETURN coalesce(got, 'null'); END $f$;
CREATE FUNCTION public.ta(_name text, _sql text, _expect text) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE got text;
BEGIN
  BEGIN got := public.t_admin(_sql); EXCEPTION WHEN OTHERS THEN got := 'ERROR: ' || SQLERRM; END;
  INSERT INTO public.t_results(name, ok) VALUES (_name || ' -> ' || left(got, 110), got LIKE _expect);
END $f$;
