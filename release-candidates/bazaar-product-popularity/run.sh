#!/usr/bin/env bash
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"
if [ "$(id -u)" = 0 ]; then W=$(mktemp -d); cp -r "$HERE" "$W/candidate"; chown -R nobody "$W"; exec setpriv --reuid=nobody --regid=nogroup --clear-groups bash "$W/candidate/run.sh"; fi
PGBIN=$(ls -d /nix/store/*-postgresql-1*/bin | head -1); export PATH="$PGBIN:$PATH"
D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres -A trust >/dev/null
pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" -w start >/dev/null
P=(psql -X -h "$D" -U postgres -d postgres -v ON_ERROR_STOP=1 -q)
"${P[@]}" -f "$HERE/setup.sql"
"${P[@]}" -f "$HERE/schema.sql"
"${P[@]}" -f "$HERE/scenarios.sql" >/dev/null
"${P[@]}" -f "$HERE/recovery.sql"
"${P[@]}" -c "SELECT public.t('Recovery retains every view total', (SELECT count(*) FROM public.bazaar_product_view_days)=(SELECT count(*) FROM public.before_recovery) AND NOT EXISTS (SELECT 1 FROM public.bazaar_product_view_days v FULL JOIN public.before_recovery b USING (product_id,view_date,views) WHERE v.product_id IS NULL OR b.product_id IS NULL)); SELECT public.t('Recovery closes public recording', NOT has_function_privilege('anon','public.record_bazaar_product_view(uuid)','EXECUTE') AND NOT has_function_privilege('authenticated','public.record_bazaar_product_view(uuid)','EXECUTE')); SELECT public.t('Recovery restores order-only application fallback', to_regprocedure('public.bazaar_popular_product_ids(uuid,integer,integer)') IS NULL);"
"${P[@]}" -At -c "SELECT CASE WHEN ok THEN 'PASS ' ELSE 'FAIL ' END||name||CASE WHEN ok THEN '' ELSE ' ['||coalesce(got,'NULL')||']' END FROM checks; SELECT count(*)||' checks, '||count(*) FILTER(WHERE NOT ok)||' failed' FROM checks; SELECT 1 / CASE WHEN count(*) FILTER(WHERE NOT ok)=0 THEN 1 ELSE 0 END FROM checks" >/dev/null
"${P[@]}" -At -c "SELECT CASE WHEN ok THEN 'PASS ' ELSE 'FAIL ' END||name FROM checks; SELECT count(*)||' checks, '||count(*) FILTER(WHERE NOT ok)||' failed' FROM checks"
