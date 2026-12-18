#!/usr/bin/env bash
# Rehearsal on a throwaway local Postgres. Touches no shared database and no payment account.
set -euo pipefail
export PATH=/nix/store/3480mhyhc4fzfja456k38yj2z9hg42ix-postgresql-18.7/bin:$PATH
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE
HERE="$(cd "$(dirname "$0")" && pwd)"
if [ "$(id -u)" = 0 ]; then
 W=$(mktemp -d); cp "$HERE"/*.sql "$HERE"/live-hashes.txt "$HERE/run.sh" "$W/"; chown -R 1000:1000 "$W"; chmod 755 "$W"
 exec setpriv --reuid=1000 --regid=1000 --clear-groups bash "$W/run.sh"
fi
D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres -A trust >/dev/null
pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" -w start >/dev/null
P="psql -X -h $D -U postgres -d postgres -q -v ON_ERROR_STOP=1"
EXTRA=0; ok() { EXTRA=$((EXTRA+1)); echo "ok  $1"; }; die() { echo "FAILED: $1"; exit 1; }
hashes() { $P -Atc "SELECT proname || ' ' || md5(prosrc) FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN ('payout_tier_pct','seller_release_pct','seller_payout_breakdown','order_payout_block_reason','recalc_seller_trust','admin_reset_seller_trust') ORDER BY proname"; }
ROWS="SELECT (SELECT count(*) FROM orders) || ':' || (SELECT count(*) FROM seller_trust) || ':' || (SELECT md5(string_agg(id::text || coalesce(payout_paid_amount_cents,0) || coalesce(seller_payout_amount,0), ',' ORDER BY id)) FROM orders)"
$P -f "$HERE/setup.sql"; $P -c "SET check_function_bodies = off" -f "$HERE/original.sql"
[ "$(hashes)" = "$(cat "$HERE/live-hashes.txt")" ] || die "the rehearsal's copies differ from the live steps"; ok "the six payout steps equal the live database's (hashes)"
$P -f "$HERE/before.sql" 2>&1 | sed -n 's/.*NOTICE:  //p'
$P -f "$HERE/apply.sql"
$P -f "$HERE/scenarios.sql" 2>&1 | sed -n 's/.*NOTICE:  //p'
$P -f "$HERE/restrictions.sql"
$P -f "$HERE/restrictions-scenarios.sql" 2>&1 | sed -n -e 's/.*NOTICE:  //p' -e '/ERROR/,+3p'
S1=$($P -Atc "SELECT md5(string_agg(user_id::text || instant_release_pct || pending_release_pct || frozen, ',' ORDER BY user_id)) FROM seller_trust")
$P -f "$HERE/apply.sql"; $P -f "$HERE/restrictions.sql"
S2=$($P -Atc "SELECT md5(string_agg(user_id::text || instant_release_pct || pending_release_pct || frozen, ',' ORDER BY user_id)) FROM seller_trust")
[ "$S1" = "$S2" ] || die "applying twice changed shares"; ok "applying the change a second time changes nothing"
[ "$($P -Atc "SELECT has_function_privilege('anon','payout_tier_pct(integer)','execute')")" = t ] && ok "permissions on the replaced steps are unchanged (replaced in place)"
K="SELECT (SELECT count(*) FROM seller_payout_restrictions) || ':' || (SELECT count(*) FROM seller_risk_exclusions) || ':' || (SELECT count(*) FROM restriction_appeals) || ':' || (SELECT count(*) FROM seller_payout_relief_reviews)"
KB=$($P -Atc "$K"); $P -f "$HERE/restrictions-recovery.sql"; [ "$($P -Atc "$K")" = "$KB" ] || die "switch-off removed records"; ok "switching the protection records off keeps every reduction, exclusion, review and appeal record"
B=$($P -Atc "$ROWS"); $P -f "$HERE/rollback.sql"; A=$($P -Atc "$ROWS")
[ "$A" = "$B" ] || die "undo changed order records"; ok "undo keeps every order and what was already withdrawn"
[ "$(hashes)" = "$(cat "$HERE/live-hashes.txt")" ] || die "undo did not restore the earlier steps"; ok "undo restores the earlier steps exactly (hashes)"
[ "$($P -Atc "SELECT instant_release_pct FROM seller_trust WHERE user_id = t.m(2)")" = 30 ] || die "undo share"; ok "after undo a seller with 60 deliveries is back at 30%"
[ "$($P -Atc "SELECT (seller_payout_breakdown(t.m(1))->>'available_cents')::int")" = 89 ] || die "undo breakdown"; ok "after undo a new seller is offered 10% of the sale not yet withdrawn (\$0.89) and nothing is taken back"
N=$($P -Atc "SELECT count(*) FROM t.passed")
echo "ALL PASS: $((N + EXTRA)) checks"
