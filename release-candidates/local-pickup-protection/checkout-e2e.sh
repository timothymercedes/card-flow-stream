#!/usr/bin/env bash
# The whole rehearsal PLUS a real Stripe Test Mode pickup checkout (tax, payment in a browser, refund, tax reversal).
# Needs the project's Test Mode keys; refuses to run with anything else. Never touches the shared database.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../.." && pwd)"
[ -n "${STRIPE_TEST_SECRET_KEY:-}" ] || { echo "Test Mode keys are not available here"; exit 1; }
# The payment form key must belong to the same account as the server test key (the Owner account in test mode).
PK="${STRIPE_TEST_PUBLISHABLE_KEY:-}"
case "$PK" in pk_test_*) ;; *) echo "refusing: the payment form key is not a Test Mode key"; exit 1;; esac
H=$(mktemp -d); chmod 777 "$H"
( R=0; APP_TEST=1 PICKUP_HOLD="$H" bash "$HERE/run.sh" > "$H/run.log" 2>&1 || R=1; echo $R > "$H/exit" ) &
for i in $(seq 1 900); do [ -f "$H/ready" ] || [ -f "$H/exit" ] && break; sleep 1; done
if [ -f "$H/ready" ]; then
  (cd "$ROOT" && PICKUP_TEST_URL=http://127.0.0.1:55463 PICKUP_TEST_JWT_SECRET="$(cat "$H/ready")" PICKUP_TEST_PK="$PK" bun run release-candidates/local-pickup-protection/checkout-flow.ts 2>&1 | grep -E "PASS|FAIL|INFO|rror" | head -120 > "$H/checkout.out") || echo "FAIL: checkout: the flow did not finish" >> "$H/checkout.out"
  chmod 666 "$H/checkout.out"; touch "$H/done"
fi
wait || true
grep -E "INFO: checkout" "$H/checkout.out" 2>/dev/null || true
grep -E "FAIL|ERROR|rror" "$H/run.log" | head -20 || true
tail -1 "$H/run.log"; exit "$(cat "$H/exit")"
