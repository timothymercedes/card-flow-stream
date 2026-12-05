#!/usr/bin/env bash
# Self-approval guard candidate on a throwaway local Postgres: shows the gap with today's function, applies the fix twice,
# runs the checks, rolls back (gap returns), applies again. Never touches the shared database.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"
if [ "$(id -u)" = 0 ]; then W=$(mktemp -d); cp "$HERE"/*.sql "$HERE/run.sh" "$W"/; chmod -R a+rX "$W"; exec setpriv --reuid=1000 --regid=1000 --clear-groups env HOME=/tmp bash "$W/run.sh"; fi
cd "$HERE"; D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres >/dev/null; pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" start >/dev/null
P="psql -h $D -U postgres -d postgres -v ON_ERROR_STOP=1 -q"; F='s/^psql:[^ ]* NOTICE:  //'
gap(){ $P -f attack.sql; $P -Atc "select 'GAP CHECK ($1): member made themselves approved = ' || (seller_status='approved') || ', balance = ' || balance_cents from profiles where username like 'member%'"; $P -c "update profiles set seller_status='none', verification_status='none', id_status=null, live_verified=false, creator_tier=null, stripe_account_id=null, stripe_payouts_enabled=false, stripe_charges_enabled=false, balance_cents=0, payout_hold=true, risk_flag=true, unpaid_strikes=2, selling_restricted_until=now()+interval '7 days', is_demo=false, public_id='PUB1', streaming_badge=null, total_stream_minutes=0, tos_accepted=false, agreements_version=null, seller_agreement_version=null, current_streak=0 where id='00000000-0000-0000-0000-0000000000c1'"; }
$P -f harness.sql
gap "before the fix"
$P -f apply.sql; $P -f apply.sql
$P -f scenarios.sql 2>&1 | sed "$F"
$P -f rollback.sql; gap "after rollback"
$P -f apply.sql; gap "after re-apply"
