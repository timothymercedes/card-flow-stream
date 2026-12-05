#!/usr/bin/env bash
# The staff repayment screen's server code against the REAL table layout: throwaway Postgres with the four
# refund-recovery steps applied exactly as written, served through PostgREST like the hosted database.
# Never touches a real database. As root:
#   setpriv --reuid=1000 --regid=1000 --clear-groups env HOME=/tmp POSTGREST_BIN=$(nix shell nixpkgs#postgrest -c which postgrest) bash scripts/refund-reversal-first/run-screen-integration.sh
set -uo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
cd "$(dirname "$0")/../.."
RC=release-candidates/refund-reversal-first; PORT=55471; API=55472
D=$(mktemp -d); trap 'kill $PGRST 2>/dev/null; pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres -A trust >/dev/null 2>&1
pg_ctl -D "$D/data" -o "-k $D -p $PORT -c listen_addresses=127.0.0.1" -l "$D/log" start -w >/dev/null
q(){ psql -h "$D" -p $PORT -U postgres -d postgres -X -At -v ON_ERROR_STOP=1 -q "$@"; }
q -f scripts/refund-reversal-first/harness-schema.sql
q -c "CREATE TABLE public.profiles (id uuid PRIMARY KEY, username text); GRANT ALL ON public.profiles TO service_role;
      INSERT INTO public.profiles VALUES ('00000000-0000-4000-8000-0000000000ad','staffa'),('00000000-0000-4000-8000-0000000000b2','staffb');"
for f in migration.sql stage2_reserve_holds.sql stage2c_late_refund_failure.sql stage2d_manual_repayment.sql; do q -f $RC/$f || { echo "FAIL: $f did not apply"; exit 1; }; done
echo "PASS: the four refund-recovery steps apply in order"
S=00000000-0000-4000-8000-00000000000a
mk(){ q -c "INSERT INTO refund_recovery_cases (case_key, environment, order_id, seller_id, status, refund_cents, reversed_cents, stripe_refund_id, refund_attempts, needs_admin_review, review_reason, manual_refund_required, events) VALUES ('$1','sandbox','$2','$S','refund_failed',$3,1425,'re_$1',1,true,'failed',true,'[{\"at\":\"2026-12-04T22:41:00Z\",\"type\":\"refund_failed_later\",\"detail\":\"x\"}]')"; }
mk case-int-0001 00000000-0000-4000-8000-000000000041 5000
mk case-int-0002 00000000-0000-4000-8000-000000000042 12849
SECRET='throwaway-secret-for-local-tests-only-32chars'
cat > "$D/pgrst.conf" <<CONF
db-uri = "postgres://postgres@127.0.0.1:$PORT/postgres"
db-schemas = "public"
db-anon-role = "anon"
jwt-secret = "$SECRET"
server-port = $API
CONF
"${POSTGREST_BIN:-postgrest}" "$D/pgrst.conf" >"$D/pgrst.log" 2>&1 & PGRST=$!
for i in $(seq 1 150); do curl -fsS http://127.0.0.1:$API/ >/dev/null 2>&1 && break; python3 -c 'import time;time.sleep(.2)'; done
TOKEN=$(python3 - "$SECRET" <<'PY'
import base64,hashlib,hmac,json,sys,time
sec=sys.argv[1].encode(); b=lambda x: base64.urlsafe_b64encode(json.dumps(x,separators=(',',':')).encode()).rstrip(b'=').decode()
h=b({'alg':'HS256','typ':'JWT'}); p=b({'role':'service_role','exp':int(time.time())+900})
print(f"{h}.{p}."+base64.urlsafe_b64encode(hmac.new(sec,f'{h}.{p}'.encode(),hashlib.sha256).digest()).rstrip(b'=').decode())
PY
)
API_URL="http://127.0.0.1:$API" API_TOKEN="$TOKEN" bun scripts/refund-reversal-first/screen-integration.ts; RC_=$?
echo "database after the run: repayments=$(q -c 'select count(*) from refund_manual_repayments') confirmed=$(q -c 'select count(*) from refund_manual_repayments where confirmed_by is not null') case status=$(q -c "select status from refund_recovery_cases where case_key='case-int-0001'") holds=$(q -c 'select count(*) from refund_recovery_holds')"
[ "$(q -c 'select count(*) from refund_manual_repayments')" = 1 ] && echo "PASS: exactly one repayment row in the database" || { echo "FAIL: repayment row count"; RC_=1; }
exit $RC_
