#!/usr/bin/env bash
# Rehearsal of the order postage privacy change on throwaway local PostgreSQL only, built from the structure snapshot
# and invented rows of the order-address rehearsal. The shared database is never contacted.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
SRC="$(cd "$(dirname "$0")" && pwd)"; S="$SRC/../security-order-addresses"
if [ "$(id -u)" = "0" ]; then
  W=$(mktemp -d); cp -r "$SRC" "$S" "$W"/; chown -R 1000:1000 "$W"; chmod 755 "$W"
  exec setpriv --reuid=1000 --regid=1000 --clear-groups env HOME="$W" bash "$W/order-postage-privacy/run.sh"
fi
cd "$S"; export PATH="$(dirname "$(readlink -f "$(command -v initdb)")"):$PATH"
D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres -A trust >/dev/null
pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" -w start >/dev/null
q="psql -X -h $D -U postgres -d postgres -q"; P="$q -v ON_ERROR_STOP=1"
M="psql -X -h $D -U authenticator -d postgres -q -v ON_ERROR_STOP=1"
$P -f harness-pre.sql
gunzip -c snapshot-tables.sql.gz > "$D/tables.sql"; gunzip -c snapshot-functions.sql.gz > "$D/functions.sql"
for pass in 1 2; do
  $q -f "$D/tables.sql" >/dev/null 2>"$D/tables.err" || true
  PGOPTIONS='-c check_function_bodies=off' $q -f "$D/functions.sql" >/dev/null 2>"$D/functions.err" || true
done
$P -f snapshot-orders-rules.sql; $P -f harness-post.sql; $P -f seed.sql
# The permissions as they are on the app today: address columns already closed to members, everything else listed per column.
$P -f apply-1-address-function.sql
$P -f "$SRC/harness-columns.sql"; $P -f "$SRC/live-functions.sql"
$P -c "select public.order_address_lock_apply()" >/dev/null   # the live switch step sets today's permissions
$P -f "$SRC/seed-values.sql"
hash() { $P -At -c "select md5(pg_get_functiondef('$1'::regprocedure))"; }
livecheck() { while IFS='=' read -r sig h; do case "$sig" in \#*|"") continue;; esac
  $P -c "INSERT INTO public.t_results(name, ok) VALUES ('$1: ${sig}', '$(hash "$sig")' = '${h}')"; done < "$SRC/live-hashes.txt"; }
livecheck "rehearsed copy is identical to the live step"
$M -f "$SRC/scenarios-before.sql"
$P --single-transaction -f "$SRC/schema.sql"; $P --single-transaction -f "$SRC/schema.sql"   # twice: repeat-safe
$M -f "$SRC/scenarios-after.sql"
# The Owner's switch, both ways and back: the two columns must stay closed whatever its position.
$P -c "select public.order_address_lock_release()" >/dev/null; $M -f "$SRC/scenarios-switch-off.sql"
$P -c "select public.order_address_lock_apply()" >/dev/null;   $M -f "$SRC/scenarios-switch-on.sql"
$P -f "$SRC/rollback.sql"
livecheck "the undo restores the live step"
$M -f "$SRC/scenarios-rollback.sql"
$P -At -c "select case when ok then 'PASS ' else 'FAIL ' end || lpad(n::text,2) || '  ' || name from public.t_results order by n"
$P -At -c "select case when count(*) filter (where not ok) = 0 then 'ALL ' || count(*) || ' CHECKS PASSED' else count(*) filter (where not ok) || ' OF ' || count(*) || ' CHECKS FAILED' end from public.t_results"
