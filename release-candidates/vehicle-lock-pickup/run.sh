#!/usr/bin/env bash
# Isolated rehearsal only: never contact the shared database.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"
W=$(mktemp -d)
trap 'rm -rf "$W"' EXIT
mkdir -p "$W/vehicle-lock" "$W/security-order-addresses"
cp "$HERE"/../vehicle-lock/{*.sql,cases.tsv,run.sh} "$W/vehicle-lock/"
cp "$HERE"/{schema.sql,rollback.sql} "$W/vehicle-lock/"
cp "$HERE"/../security-order-addresses/{harness-pre.sql,harness-post.sql,snapshot-orders-rules.sql,snapshot-tables.sql.gz,snapshot-functions.sql.gz} "$W/security-order-addresses/"
# Keep the original setup and all eight guards; replace only the classifier under test.
python3 - "$HERE" "$W" <<'PY'
from pathlib import Path
import sys
h,w=map(Path,sys.argv[1:])
base=(h.parent/'vehicle-lock/schema.sql').read_text()
start=base.index('create or replace function public.listing_reads_as_vehicle(')
end=base.index('create or replace function public.vehicle_lock_refuse()',start)
(w/'vehicle-lock/schema.sql').write_text(base[:start]+(h/'schema.sql').read_text()+'\n'+base[end:])
r=w/'vehicle-lock/run.sh'
s=r.read_text().replace('$P -f recovery.sql', '''$P -f rollback.sql
$P -c "insert into t_results(name, ok) values ('rollback restores the exact live classifier definition', md5(pg_get_functiondef('public.listing_reads_as_vehicle(text,text,text,jsonb)'::regprocedure)) = '8bd9b8a787d4d5894b7eb046a4aa016c')"
$P -c "insert into t_results(name, ok) values ('rollback restores the previous pickup behavior', public.listing_reads_as_vehicle('collectibles','2024 Panini Prizm Box','Local pickup available','{}'))"
$P -f schema.sql
$P -c "insert into t_results(name, ok) values ('reapply fixes pickup again', not public.listing_reads_as_vehicle('collectibles','2024 Panini Prizm Box','Local pickup available','{}'))"
$P -f recovery.sql''')
r.write_text(s)
PY
chmod -R a+rX "$W"
if [ "$(id -u)" = 0 ]; then
  setpriv --reuid=1000 --regid=1000 --clear-groups env HOME=/tmp bash "$W/vehicle-lock/run.sh"
else
  bash "$W/vehicle-lock/run.sh"
fi
