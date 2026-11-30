INSERT INTO public.arena_battles(id,log) VALUES ('90000000-0000-0000-0000-000000000001','[{"round":1,"mine":481,"theirs":956,"winner":"theirs"}]');
SET ROLE authenticated;
DO $$ BEGIN
 IF (SELECT count(id) FROM public.arena_battles)<>1 THEN RAISE EXCEPTION 'safe history column lost'; END IF;
 BEGIN
  PERFORM log FROM public.arena_battles;
  RAISE EXCEPTION 'member could read historical private power directly';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SET ROLE anon;
DO $$ BEGIN
 BEGIN
  PERFORM log FROM public.arena_battles;
  RAISE EXCEPTION 'guest could read private battle logs';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SET ROLE service_role;
DO $$ BEGIN
 IF (SELECT log->0->>'theirs' FROM public.arena_battles LIMIT 1)<>'956' THEN RAISE EXCEPTION 'historical stored log was changed'; END IF;
END $$;
RESET ROLE;
SELECT 'PASS: direct private-power reads denied; safe history and unchanged retained logs preserved' AS result;