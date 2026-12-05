-- CANDIDATE, NOT APPLIED. Needs the owner's explicit approval (shared live database).
-- Step 2 of 2. Run ONLY after step 1 is applied AND the updated screens are published: the currently published
-- screens read whole orders, and that read is refused once this runs.
-- Safe to run twice. Undo with rollback.sql.
--
-- Signed-in members can no longer read ship_name, ship_address, ship_city or ship_zip from orders directly; every
-- other column stays readable under the existing row rules. Writing is unchanged (buyers still enter and correct
-- their address), and the server and scheduled jobs are unaffected. No row, trigger or row rule is changed.
-- A column added to orders later is NOT readable by members until this block is run again.
DO $do$
DECLARE cols text;
BEGIN
  IF to_regprocedure('public.order_addresses(uuid[])') IS NULL THEN
    RAISE EXCEPTION 'Apply step 1 first: public.order_addresses(uuid[]) is missing';
  END IF;
  SELECT string_agg(quote_ident(attname), ', ' ORDER BY attnum) INTO cols
  FROM pg_attribute
  WHERE attrelid = 'public.orders'::regclass AND attnum > 0 AND NOT attisdropped
    AND attname NOT IN ('ship_name', 'ship_address', 'ship_city', 'ship_zip');
  REVOKE SELECT ON public.orders FROM authenticated;
  EXECUTE format('GRANT SELECT (%s) ON public.orders TO authenticated', cols);
END $do$;
