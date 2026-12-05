-- Undo apply-2 then apply-1. Members can read whole orders again, exactly as before.
DO $do$
DECLARE cols text;
BEGIN
  SELECT string_agg(quote_ident(attname), ', ' ORDER BY attnum) INTO cols
  FROM pg_attribute WHERE attrelid = 'public.orders'::regclass AND attnum > 0 AND NOT attisdropped;
  GRANT SELECT ON public.orders TO authenticated;
  EXECUTE format('REVOKE SELECT (%s) ON public.orders FROM authenticated', cols);
END $do$;
DROP FUNCTION IF EXISTS public.order_addresses(uuid[]);
