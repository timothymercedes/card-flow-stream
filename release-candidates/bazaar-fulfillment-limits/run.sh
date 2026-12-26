#!/usr/bin/env bash
# Disposable local rehearsal. Copies structure-only snapshots and invented fixtures; no shared database access.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"; W=$(mktemp -d)
trap 'rm -rf "$W"' EXIT
for name in bazaar-fulfillment-limits bazaar-auto-fulfillment security-order-addresses bazaar-live-payments payment-release-row-fix; do cp -r "$HERE/../$name" "$W/"; done
mkdir -p "$W/drizzle"; cp "$HERE/../../drizzle/migrations/0256_tax_state_register.sql" "$W/drizzle/"
python3 - "$W" <<'PY'
import pathlib,sys
w=pathlib.Path(sys.argv[1]); p=w/'bazaar-auto-fulfillment/run.sh'; s=p.read_text()
a=s.index('if [ "$(id -u)"'); b=s.index('for d in /nix/store',a); s=s[:a]+s[b:]
s=s.replace('# Production switch-off: stops everything, keeps every record.', '''# The additional limits, against the already-rehearsed original package.
$P -v ON_ERROR_STOP=1 -f ../bazaar-fulfillment-limits/scenarios.sql >/dev/null
# Production switch-off: stops everything, keeps every record.''')
p.write_text(s)
PY
if [ "$(id -u)" = 0 ]; then
  chown -R 1000:1000 "$W"; chmod 755 "$W"
  setpriv --reuid=1000 --regid=1000 --clear-groups env HOME="$W" bash "$W/bazaar-auto-fulfillment/run.sh"
else bash "$W/bazaar-auto-fulfillment/run.sh"; fi
