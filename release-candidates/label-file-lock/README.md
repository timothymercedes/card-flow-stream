# Locked label files

**Status: rehearsed, not applied.** Nothing here buys, voids or changes postage, and no existing record is moved when it is applied.

## What it closes
After a package is verified, accepted or fulfilled (or its order is closed) the server already refused the label, but the
carrier's file address stayed on the order, where the seller's own browser could still read it. `apply.sql`:

- moves that address off the order into `order_label_files`, readable only by the server, in the same save that locks the label
  (the lock rule is the SQL twin of `sellerLabelAccessProblem` in `src/lib/shippingStages.ts`; keep the two together);
- adds the staff exception: `staff_authorize_label_reprint(order, reason)` — owner or administrator, personal code entered,
  written reason, never on an order they bought or sold, not for closed orders, one open authorization per order,
  valid 30 minutes, used once by the server, recorded in `admin_action_log`, seller told once.

The step runs last among the order's before-save steps; a failed file write rolls back the scan/save, so a verified package never retains an exposed address.
A copy the seller already printed or saved before the lock cannot be recalled.

## Evidence
`bash run.sh` (throwaway database, live order table and notice step): preflight, 30 checks, a forced keeping failure that
rolls back the save, switch-off (`recovery.sql`, keeps every record), switch back on, and rehearsal-only removal.

## Apply
1. `preflight.sql` on live: every row `ok` (the last row may be a note).
2. `apply.sql` unchanged.
3. Undo on production: `recovery.sql` only. `rollback.sql` is rehearsal-only and refuses while records exist.
