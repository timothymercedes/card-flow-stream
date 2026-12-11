-- One line per table that holds rows: name, row count and a fingerprint of every row with random ids and clock times blanked.
CREATE FUNCTION pg_temp.fp(_t regclass) RETURNS text LANGUAGE plpgsql AS $$
DECLARE _n bigint; _h text;
BEGIN
  EXECUTE format($q$SELECT count(*), md5(coalesce(string_agg(x, '|' ORDER BY x), '')) FROM (
    SELECT regexp_replace(regexp_replace(regexp_replace(to_jsonb(t)::text,
      '(?!00000000-0000-0000-0000-)[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}', 'UUID', 'g'),
      '20[0-9]{2}-[0-9]{2}-[0-9]{2}[T ][0-9:.]+(\+[0-9:]+|Z)?', 'TS', 'g'), 'PB-[0-9]+', 'PB-N', 'g') x FROM %s t) s$q$, _t) INTO _n, _h;
  RETURN CASE WHEN _n > 0 THEN _t::text || ' ' || _n || ' ' || _h END;
END $$;
SELECT f FROM (SELECT pg_temp.fp(c.oid::regclass) f FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname NOT LIKE 't\_%' ORDER BY c.relname) s WHERE f IS NOT NULL;
