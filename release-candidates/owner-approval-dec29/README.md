# Owner approval request — Dec 29 2026

Three prepared database changes. Each was rehearsed on a throwaway local database; none is applied. They touch different objects (checked: no function, rule, trigger or table is named by two of them) and can be approved together or one at a time, in this order.

| # | Change | What it does on the live site | Risk if not applied | Undo |
|---|--------|-------------------------------|---------------------|------|
| 1 | `../order-policy-repair` | Sellers can save shipment progress and buyers can correct an unpaid address again. All pinned values stay pinned. | Shipping stays blocked for every seller. | `rollback.sql` (restores the rules exactly, brings the failure back) |
| 2 | `../security-findings-dec29` | Closes the 12 open security findings (auction queue, staff records, account holds, suspended renames, chat limits, daily reward, evidence times, store prices, Arena badges). | The 12 findings stay open. | `rollback.sql` (restores the four live functions and three rules exactly) |
| 3 | `../staff-order-exceptions` | Overdue shipments and cancelled paid orders owed a refund become staff cases once each; owners and administrators get one in-app notice per case and per member help request. | Staff see help requests only; no overdue escalation, no instant staff notice. | `recovery.sql` (switch off, keeps every case) |

## Before each one (read-only, on live)
1. `order-policy-repair/preflight.sql` — `update_rules_md5=e7307f0b6fe53af826fcbf3347b62047`, `select_rules_md5=102ff7ea32ba2eeabc46555e855d21e2`, `guards_md5=701b0630afb644abc3624b61100ce252`.
2. `security-findings-dec29/live-hashes.txt` compared with live, as its `run.sh` does.
3. `staff-order-exceptions/preflight.sql` — `notice_md5=48bdff70f1229d1c3a3e9aae49126db5`.
Any row that does not say ok stops the release.

## After each one
1. `order-policy-repair/live-noop-check.py` no longer returns 42P17; one seller confirms a save on their own order. Only then is the shipping blocker reported as fixed.
2. Re-run the security scan; mark a finding fixed only when the scan agrees.
3. The next hourly shipping run reports `staff_cases`; the portal shows the "Overdue shipments and refunds due" count.

## Evidence (all run Dec 29 2026 on this commit)
- `order-policy-repair/run.sh`: live fingerprints match; 3 cases reproduce the live error; 32 cases pass after; the error returns after the undo.
- `security-findings-dec29/run.sh`: 64 checks before, after and after the undo; simultaneous-claim race 2 → 1.
- `staff-order-exceptions/run.sh`: live copies verified; 55 checks; switch-off and removal proven.
- `combined.sh`: parts 1 and 3 on one database with the live order guards.

## Not covered by any rehearsal
Real carrier labels, real card payments, refunds through the payment provider, payouts, push delivery to a phone, and the live hosting of the staff code check. These need a supervised live check after release.
