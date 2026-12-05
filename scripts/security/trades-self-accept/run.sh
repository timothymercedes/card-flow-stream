#!/usr/bin/env bash
# Proves on a throwaway local Postgres that a trade's sender cannot accept their own offer,
# using the live policies/grants (harness-schema.sql) and the trade_action body from migration 0071.
# Postgres refuses to start as root: run as an unprivileged user from a copy that user can read.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL || true
cd "$(dirname "$0")/../../.."
H=scripts/security/trades-self-accept
D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres >/dev/null
pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" start >/dev/null
python3 - "$D/fn.sql" <<'PY'
import re,sys
s=open('drizzle/migrations/0071_security_0076_authorization_followup.sql').read()
m=re.search(r"CREATE OR REPLACE FUNCTION public\.trade_action\(.*?\$\$.*?\$\$;\nREVOKE ALL ON FUNCTION public\.trade_action[^\n]*\nGRANT EXECUTE ON FUNCTION public\.trade_action[^\n]*", s, re.S)
open(sys.argv[1],'w').write(m.group(0)+"\nSELECT md5(prosrc) AS trade_action_fingerprint FROM pg_proc WHERE proname='trade_action';\n")
PY
psql -h "$D" -U postgres -d postgres -v ON_ERROR_STOP=1 -q -f $H/harness-schema.sql
psql -h "$D" -U postgres -d postgres -v ON_ERROR_STOP=1 -q -f "$D/fn.sql"
psql -h "$D" -U postgres -d postgres -q -f $H/scenarios.sql 2>&1
