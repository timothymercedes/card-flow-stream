#!/usr/bin/env bash
# Rehearses the accepted-offer release on a throwaway local Postgres. The shared database is never contacted.
set -euo pipefail
if [ "$(id -u)" = 0 ]; then exec setpriv --reuid=1000 --regid=1000 --clear-groups bash "$0"; fi
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"
D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres -A trust >/dev/null
pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" -w start >/dev/null
P="psql -X -h $D -U postgres -d postgres -q -At -v ON_ERROR_STOP=1"
$P -f "$HERE/harness.sql"
$P -f "$HERE/schema.sql"
$P -f "$HERE/scenarios.sql"
# Two sessions at once: a payment settling holds the listing lock while the buyer cancels.
$P -c "SELECT reset_case('paid_race')"
( $P -c "BEGIN; SELECT 1 FROM listings WHERE id=(SELECT listing FROM c) FOR UPDATE; SELECT pg_sleep(1.5); UPDATE orders SET payment_status='paid' WHERE id=(SELECT ord FROM c); COMMIT;" >/dev/null ) &
sleep 0.4
$P -c "SELECT t('race: cancel that arrives during payment settlement waits, then is refused', (release_accepted_offer((SELECT offer FROM c),(SELECT buyer FROM c),'buyer_cancelled')->>'reason')='already_paid')"
wait
$P -c "SELECT t('race: the paid order survives and the listing stays closed', (SELECT payment_status FROM orders WHERE id=(SELECT ord FROM c))='paid' AND (SELECT closed_at IS NOT NULL FROM listings WHERE id=(SELECT listing FROM c)))"
# Two cancels at once: exactly one wins.
$P -c "SELECT reset_case('double')"
( $P -c "SELECT set_config('x.a', release_accepted_offer((SELECT offer FROM c),(SELECT buyer FROM c),'buyer_cancelled')->>'ok', false); INSERT INTO results2 SELECT current_setting('x.a')" >/dev/null ) &
( $P -c "SELECT set_config('x.a', release_accepted_offer((SELECT offer FROM c),(SELECT buyer FROM c),'buyer_cancelled')->>'ok', false); INSERT INTO results2 SELECT current_setting('x.a')" >/dev/null ) &
wait
$P -c "SELECT t('race: two cancels at once, exactly one releases', (SELECT count(*) FILTER (WHERE v='true')=1 AND count(*)=2 FROM results2))"
$P -c "SELECT t('race: buyer and seller are each told once', (SELECT count(*) FROM notifications)=2)"
# Timed release and payment settlement at once: the payment holds the listing lock, the release waits and is then refused.
$P -c "SELECT reset_case('expiry_paid_race'); UPDATE listings SET closed_at = now() - interval '31 minutes' WHERE id=(SELECT listing FROM c)"
( $P -c "BEGIN; SELECT 1 FROM listings WHERE id=(SELECT listing FROM c) FOR UPDATE; SELECT pg_sleep(1.5); UPDATE orders SET payment_status='paid' WHERE id=(SELECT ord FROM c); COMMIT;" >/dev/null ) &
sleep 0.4
$P -c "SELECT t('race: timed release during payment settlement waits, then is refused', (release_accepted_offer((SELECT offer FROM c),NULL,'expired')->>'reason')='already_paid')"
wait
$P -c "SELECT t('race: the paid order survives the timed release and the listing stays sold', (SELECT payment_status FROM orders WHERE id=(SELECT ord FROM c))='paid' AND (SELECT closed_by FROM listings WHERE id=(SELECT listing FROM c))='offer')"
# Buyer cancel and timed release at the same moment: exactly one takes effect.
$P -c "SELECT reset_case('cancel_vs_expiry'); UPDATE listings SET closed_at = now() - interval '31 minutes' WHERE id=(SELECT listing FROM c)"
( $P -c "INSERT INTO results2 SELECT release_accepted_offer((SELECT offer FROM c),(SELECT buyer FROM c),'buyer_cancelled')->>'ok'" >/dev/null ) &
( $P -c "INSERT INTO results2 SELECT release_accepted_offer((SELECT offer FROM c),NULL,'expired')->>'ok'" >/dev/null ) &
wait
$P -c "SELECT t('race: cancel and timed release at once, exactly one releases', (SELECT count(*) FILTER (WHERE v='true')=1 AND count(*)=2 FROM results2))"
$P -c "SELECT t('race: listing open once, one notice each, no order left', (SELECT closed_at IS NULL FROM listings WHERE id=(SELECT listing FROM c)) AND (SELECT count(*) FROM notifications)=2 AND (SELECT count(*) FROM orders)=0)"
$P -f "$HERE/rollback.sql" >/dev/null 2>&1
$P -c "SELECT t('rollback: function removed, wider rule kept because cancelled offers exist', to_regprocedure('public.release_accepted_offer(uuid,uuid,text,text)') IS NULL AND EXISTS(SELECT 1 FROM pg_constraint WHERE conname='offers_status_check_v2'))"
echo "---"; $P -c "SELECT CASE WHEN ok THEN 'PASS ' ELSE 'FAIL ' END || name FROM results ORDER BY n"
$P -c "SELECT count(*) FILTER (WHERE ok) || ' of ' || count(*) || ' checks passed' FROM results"
[ "$($P -c "SELECT count(*) FROM results WHERE NOT ok")" = 0 ]
