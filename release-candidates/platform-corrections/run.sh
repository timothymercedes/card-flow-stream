#!/usr/bin/env bash
# Rehearses the platform-corrections candidate on two throwaway local Postgres servers built from the
# structure-only snapshot of the live database: one with the live offer steps (master-platform), one with the
# live Community activity steps. The shared database is never contacted.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"; NAME="$(basename "$HERE")"
if [ "$(id -u)" = "0" ]; then
  W=$(mktemp -d); cp -r "$HERE" "$HERE/../security-order-addresses" "$HERE/../master-platform" "$HERE/../community-activity" "$HERE/../member-account-sync" "$W"/
  mkdir -p "$W/drizzle"; cp "$HERE/../../drizzle/migrations/0157_community_activity_deleted_posts.sql" "$W/drizzle/"
  chown -R 1000:1000 "$W"; chmod 755 "$W"
  exec setpriv --reuid=1000 --regid=1000 --clear-groups env HOME="$W" bash "$W/$NAME/run.sh"
fi
cd "$HERE"; S=../security-order-addresses; MP=../master-platform; CA=../community-activity; AS=../member-account-sync
FIX157=../drizzle/0157_community_activity_deleted_posts.sql; [ -f "$FIX157" ] || FIX157=../../drizzle/migrations/0157_community_activity_deleted_posts.sql
FAILED=0
T_FN="CREATE TABLE public.t_results(n serial, name text, ok boolean); GRANT ALL ON public.t_results, public.t_results_n_seq TO authenticator, anon, authenticated, service_role;
CREATE FUNCTION public.t(_name text, _role text, _uid text, _sql text, _expect text) RETURNS void LANGUAGE plpgsql AS \$f\$
DECLARE got text;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('role', _role, 'sub', coalesce(_uid, ''))::text, true);
  EXECUTE format('SET LOCAL ROLE %I', _role);
  BEGIN EXECUTE _sql INTO got; got := coalesce(got, 'null'); EXCEPTION WHEN OTHERS THEN got := 'ERROR: ' || SQLERRM; END;
  RESET ROLE;
  INSERT INTO public.t_results(name, ok) VALUES (_name || ' -> ' || left(got, 110), got LIKE _expect);
END \$f\$;"
FINGER="select md5(coalesce(string_agg(c.relname || ':' || coalesce(c.relacl::text,'') || ':' || c.relrowsecurity, ',' order by c.relname),'')) || md5(coalesce((select string_agg(pol.polname || coalesce(pg_get_expr(pol.polqual, pol.polrelid),'') || coalesce(pg_get_expr(pol.polwithcheck, pol.polrelid),''), ',' order by pol.polrelid::text, pol.polname) from pg_policy pol),'')) || md5(coalesce((select string_agg(p.oid::regprocedure::text || md5(p.prosrc) || coalesce(p.proacl::text,''), ',' order by p.oid::regprocedure::text) from pg_proc p where p.pronamespace='public'::regnamespace and p.proname not in (__SKIP__)),'')) from pg_class c where c.relnamespace='public'::regnamespace and c.relkind='r' and c.relname <> 't_results'"
base() { # $1 = work dir
  initdb -D "$1/data" -U postgres -A trust >/dev/null
  pg_ctl -D "$1/data" -o "-k $1 -c listen_addresses=''" -l "$1/log" -w start >/dev/null
  P="psql -X -h $1 -U postgres -d postgres -q"
  $P -v ON_ERROR_STOP=1 -f $S/harness-pre.sql
  gunzip -c $S/snapshot-tables.sql.gz > "$1/tables.sql"; gunzip -c $S/snapshot-functions.sql.gz > "$1/functions.sql"
  for pass in 1 2; do
    $P -f "$1/tables.sql" >/dev/null 2>"$1/tables.err" || true
    PGOPTIONS='-c check_function_bodies=off' $P -f "$1/functions.sql" >/dev/null 2>"$1/functions.err" || true
  done
  $P -v ON_ERROR_STOP=1 -f $S/snapshot-orders-rules.sql
  $P -v ON_ERROR_STOP=1 -f $S/harness-post.sql
}
report() { # $1 = title
  echo "== $1"
  $P -At -c "select case when ok then 'PASS ' else 'FAIL ' end || lpad(n::text,3) || '  ' || name from public.t_results order by n"
  $P -At -c "select case when count(*) filter (where not ok) = 0 then 'ALL ' || count(*) || ' CHECKS PASSED' else count(*) filter (where not ok) || ' OF ' || count(*) || ' CHECKS FAILED' end from public.t_results"
  [ "$($P -At -c "select count(*) from public.t_results where not ok")" = 0 ] || FAILED=1
}
sqlcheck() { local got; got=$($P -At -c "$2"); $P -c "insert into public.t_results(name, ok) values (\$n\$$1 -> $got\$n\$, \$g\$$got\$g\$ = \$w\$$3\$w\$)"; }

# ---------- Offers: the buyer's own counteroffer ----------
D1=$(mktemp -d); D2=""; trap 'pg_ctl -D "$D1/data" stop -m immediate >/dev/null 2>&1 || true; [ -n "$D2" ] && pg_ctl -D "$D2/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D1" "$D2"' EXIT
base "$D1"
$P -v ON_ERROR_STOP=1 -c "$T_FN"
$P -v ON_ERROR_STOP=1 -f $MP/setup.sql
for f in $MP/schema/*.sql; do $P -v ON_ERROR_STOP=1 -f "$f"; done
$P -v ON_ERROR_STOP=1 -f $MP/seed/01_people_and_vault.sql >/dev/null
$P -v ON_ERROR_STOP=1 -f $MP/seed/07_offers_payment.sql >/dev/null
sqlcheck "before: the two offer steps being replaced are byte-for-byte the ones live today" "select string_agg(proname || ':' || md5(prosrc), ',' order by proname) from pg_proc where pronamespace='public'::regnamespace and proname in ('seller_counter_listing_offer','offer_history_record')" "$(grep -E '^(offer_history_record|seller_counter_listing_offer):' live-hashes.txt | paste -sd,)"
SKIP1="'seller_counter_listing_offer','offer_history_record','listing_offer_window','buyer_counter_listing_offer','t'"; F1="${FINGER/__SKIP__/$SKIP1}"
BEFORE=$($P -At -c "$F1"); ROWS0=$($P -At -c "select md5(string_agg(id::text||amount::text||status||coalesce(counter_amount::text,''), ',' order by id)) from public.offers")
$P -v ON_ERROR_STOP=1 --single-transaction -f offers.sql
sqlcheck "existing tables, permissions, policies and every other step are unchanged" "select (\$\$$BEFORE\$\$ = ($F1))::text" "true"
sqlcheck "existing offers are untouched by applying the change" "select md5(string_agg(id::text||amount::text||status||coalesce(counter_amount::text,''), ',' order by id)) from public.offers" "$ROWS0"
sqlcheck "guests cannot call the buyer's counter step" "select has_function_privilege('anon', 'public.buyer_counter_listing_offer(uuid,numeric)', 'EXECUTE')::text" "false"
sqlcheck "nobody's browser can call the window helper" "select (has_function_privilege('anon', 'public.listing_offer_window(uuid)', 'EXECUTE') or has_function_privilege('authenticated', 'public.listing_offer_window(uuid)', 'EXECUTE'))::text" "false"
psql -X -h "$D1" -U authenticator -d postgres -q -v ON_ERROR_STOP=1 -f scenarios-offers.sql >/dev/null
$P -v ON_ERROR_STOP=1 --single-transaction -f rollback-offers-check.sql >/dev/null
report "Offers: buyer counteroffers"
pg_ctl -D "$D1/data" stop -m immediate >/dev/null 2>&1 || true

# ---------- Vault announcements follow the Vault setting ----------
D2=$(mktemp -d)
base "$D2"
$P -v ON_ERROR_STOP=1 -f $AS/schema.sql
$P -v ON_ERROR_STOP=1 -f $CA/setup.sql
$P -v ON_ERROR_STOP=1 -f $CA/fixtures.sql
$P -v ON_ERROR_STOP=1 --single-transaction -f $CA/schema.sql
$P -v ON_ERROR_STOP=1 -f "$FIX157"
$P -v ON_ERROR_STOP=1 -c "$T_FN"
sqlcheck "before: the two Community steps being replaced are byte-for-byte the ones live today" "select string_agg(proname || ':' || md5(prosrc), ',' order by proname) from pg_proc where pronamespace='public'::regnamespace and proname in ('community_activity_current','community_vault_activity')" "$(grep -E '^(community_activity_current|community_vault_activity):' live-hashes.txt | paste -sd,)"
SKIP2="'community_activity_current','community_vault_activity','community_vault_open','community_vault_setting_activity','t'"; F2="${FINGER/__SKIP__/$SKIP2}"
BEFORE=$($P -At -c "$F2")
$P -v ON_ERROR_STOP=1 -f seed-vault.sql >/dev/null
POSTS0=$($P -At -c "select md5(coalesce(string_agg(id::text||caption||coalesce(activity_kind,''), ',' order by id),'')) from public.posts")
$P -v ON_ERROR_STOP=1 --single-transaction -f vault.sql
sqlcheck "existing tables, permissions, policies and every other step are unchanged" "select (\$\$$BEFORE\$\$ = ($F2))::text" "true"
sqlcheck "existing posts are untouched by applying the change" "select md5(coalesce(string_agg(id::text||caption||coalesce(activity_kind,''), ',' order by id),'')) from public.posts" "$POSTS0"
sqlcheck "the only new trigger is the one on the Vault setting" "select string_agg(tgname, ',') from pg_trigger where tgrelid='public.vault_settings'::regclass and not tgisinternal" "community_vault_setting_activity"
$P -v ON_ERROR_STOP=1 -f scenarios-vault.sql >/dev/null
report "Vault announcements follow the Vault setting"
[ "$FAILED" = 0 ]
