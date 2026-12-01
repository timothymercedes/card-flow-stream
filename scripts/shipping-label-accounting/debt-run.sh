#!/usr/bin/env bash
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL
D=$(mktemp -d)
export PGHOST=$D PGPORT=55441 PGUSER=postgres PGDATABASE=postgres
initdb -D "$D/data" -U postgres -A trust >/dev/null
pg_ctl -D "$D/data" -o "-k $D -p 55441 -c listen_addresses=''" -l "$D/log" start -w >/dev/null
trap 'pg_ctl -D "$D/data" stop -m fast >/dev/null; rm -rf "$D"' EXIT
q(){ psql -X -v ON_ERROR_STOP=1 -q "$@"; }
q -f scripts/shipping-label-accounting/debt-harness.sql
q -f release-candidates/shipping-label-accounting/recording.review.sql
q -f release-candidates/shipping-label-accounting/debt.review.sql
q -f release-candidates/shipping-label-accounting/payout-integration.review.sql
q -f scripts/shipping-label-accounting/debt-scenarios.sql
q -f scripts/shipping-label-accounting/concurrency.sql >/dev/null
q -c "SELECT recover_seller_shipping_debt('00000000-0000-0000-0000-000000000042','concurrent_same_batch');" >/dev/null & A=$!
q -c "SELECT recover_seller_shipping_debt('00000000-0000-0000-0000-000000000042','concurrent_same_batch');" >/dev/null & B=$!
wait "$A"; wait "$B"
q -c "DO \$\$ BEGIN IF (SELECT count(*) FROM seller_shipping_recovery_allocations WHERE seller_id='00000000-0000-0000-0000-000000000042')<>1 OR (SELECT shipping_debt_recovered_cents FROM orders WHERE id='00000000-0000-0000-0000-000000000043')<>475 THEN RAISE EXCEPTION 'Concurrent recovery duplicated'; END IF; END \$\$;"
q -c "SELECT record_label_refund('tx_concurrent','ref_concurrent',475,'SUCCESS');" >/dev/null & A=$!
q -c "SELECT record_label_refund('tx_concurrent','ref_concurrent',475,'SUCCESS');" >/dev/null & B=$!
wait "$A"; wait "$B"
q -c "DO \$\$ BEGIN IF (SELECT shipping_debt_recovered_cents FROM orders WHERE id='00000000-0000-0000-0000-000000000043')<>0 OR (SELECT count(*) FROM notifications WHERE user_id='00000000-0000-0000-0000-000000000042')<>3 THEN RAISE EXCEPTION 'Concurrent refunds overcredited'; END IF; END \$\$;"
printf 'PASS: simultaneous duplicate recovery and simultaneous refund restore once\n'
