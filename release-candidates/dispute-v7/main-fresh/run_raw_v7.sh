#!/usr/bin/env bash
# Probe: apply the UNMODIFIED V7 candidate to the actual-Main model. Disposable DB only.
set -uo pipefail
root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"; out=/tmp/v7-main-raw; rm -rf $out; mkdir -p $out/data $out/socket; chown -R 1000:1000 $out
run=(setpriv --reuid 1000 --regid 1000 --clear-groups)
"${run[@]}" initdb -D $out/data -E UTF8 --no-locale -U postgres >/dev/null
"${run[@]}" pg_ctl -D $out/data -l $out/pg.log -o "-k $out/socket -p 55479 -h 127.0.0.1" -w start >/dev/null
trap '"${run[@]}" pg_ctl -D $out/data -m fast -w stop >/dev/null' EXIT
export PGHOST=$out/socket PGPORT=55479 PGUSER=postgres PGDATABASE=postgres OUT=$out
psql -X -q -v ON_ERROR_STOP=1 -f $root/main_baseline.sql && psql -X -q -v ON_ERROR_STOP=1 -f $root/main_history.sql && echo BASELINE OK
psql -X -v ON_ERROR_STOP=1 -f $root/../v5_actual.sql > $out/v5.log 2>&1; echo "V5 exit $?"; grep -m3 -B2 ERROR $out/v5.log
psql -X -v ON_ERROR_STOP=1 -f $root/../0066_dispute_v7_upgrade_and_security.sql > $out/m.log 2>&1; echo "V7 exit $?"; grep -m3 -B2 ERROR $out/m.log
