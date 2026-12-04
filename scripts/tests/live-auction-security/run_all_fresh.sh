#!/usr/bin/env bash
# Fresh rerun of every live-auction security suite, one after another, on disposable PostgreSQL only.
# Output: release-candidates/live-auction-security/fresh-run/<name>.txt plus SUMMARY.txt. Exits non-zero on any failure.
set -uo pipefail
ROOT=$(cd "$(dirname "$0")/../../.." && pwd); HERE="$ROOT/scripts/tests/live-auction-security"
OUT="$ROOT/release-candidates/live-auction-security/fresh-run"; mkdir -p "$OUT"; : > "$OUT/SUMMARY.txt"
echo "Fresh run started $(date -u +%FT%TZ) at commit $(git -C "$ROOT" rev-parse --short HEAD)" | tee -a "$OUT/SUMMARY.txt"
BAD=0
for s in run_guard_tests run_settlement_fix_tests run_close_guard_tests run_privileges_v1_3_tests run_safe_cancel_v1_4_tests run_final_sequence_rehearsal run_whip_combined_rehearsal run_full_chain_in_order; do
  [ -f "$HERE/$s.sh" ] || { echo "MISSING $s" | tee -a "$OUT/SUMMARY.txt"; BAD=1; continue; }
  START=$(date +%s)
  # suites that start PostgreSQL themselves without dropping root are run as the unprivileged user
  if [ "$(id -u)" = 0 ] && ! grep -q 'as_pg()' "$HERE/$s.sh"; then setpriv --reuid=1000 --regid=1000 --clear-groups env HOME=/tmp bash "$HERE/$s.sh" > "$OUT/$s.txt" 2>&1; RC=$?
  else bash "$HERE/$s.sh" > "$OUT/$s.txt" 2>&1; RC=$?; fi
  P=$(grep -cE '^(PASS|ok)\b' "$OUT/$s.txt" || true); F=$(grep -cE '^(FAIL|not ok)\b' "$OUT/$s.txt" || true)
  echo "$s: exit $RC, PASS lines $P, FAIL lines $F, $(( $(date +%s)-START ))s | $(grep -E '([0-9]+ passed|TOTAL|RESULT)' "$OUT/$s.txt" | tail -3 | tr '\n' ';' | cut -c1-300)" | tee -a "$OUT/SUMMARY.txt"
  [ $RC = 0 ] && [ "$F" = 0 ] || BAD=1
done
echo "Finished $(date -u +%FT%TZ) overall=$([ $BAD = 0 ] && echo PASS || echo FAIL)" | tee -a "$OUT/SUMMARY.txt"
exit $BAD
