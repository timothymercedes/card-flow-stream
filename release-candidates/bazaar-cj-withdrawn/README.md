# CJ products that CJ has withdrawn — risk review and held fix (Dec 5 2026)

Status: REVIEW ONLY. Nothing here is published or applied. The shared database was only read.
PB Bazaar checkout is Stripe Test Mode only; no real customer payment can be taken for a Bazaar product today.

## What the shared database shows (read-only, Dec 5 2026 00:35 UTC)

| Fact | Number |
|---|---|
| Published products, all suppliers | 5,842 |
| Published CJ products | 4,974 |
| Published CJ products a shopper can actually buy right now | 265 |
| Published CJ products whose last CJ check is older than 24 hours | 4,704 |
| ... older than 72 hours | 4,064 (oldest check: Nov 23) |
| Approved CJ options on published products | 34,549 (28,249 not checked in 24 hours) |
| CJ option checks completed per day (last 6 days) | 2,100 to 3,700 |
| New CJ products imported per day (last 6 days) | 4,500 to 8,400 |
| CJ options rejected "no US shipping" in the last 7 days | 24,761 |
| Bazaar orders ever placed | 3 (all Test Mode) |

## Can a customer buy a product CJ has withdrawn? No — two safeguards are already live

1. What shoppers are shown. An option is only offered when its supplier record is approved, verified and
   was checked with CJ within the last 24 hours. Anything older is shown as not available. Verified with the
   availability function copied verbatim from the shared database: `scripts/bazaar-cj-withdrawn/run.sh`,
   10 of 10 checks pass (`shopper_view_results.txt`).
2. Checkout. Before any order, stock hold or payment exists, checkout asks CJ again for the product, its
   stock and shipping. If CJ says the product is gone, or does not answer, checkout stops and no payment is
   taken.

So the real exposure is not a wrongful sale. It is:

- A. A withdrawn product stays listed as "published" and is asked about again every minute (seen live now:
  the scan's last error is "Product has been removed from shelves" for one product last checked Nov 23).
  It wastes CJ requests; shoppers see it as unavailable.
- B. A shopper who reaches checkout in the window between CJ withdrawing a product and the next check is
  told "try again shortly", which is wrong: the product is gone.
- C. Today's live scan treats a failed shipping quote as "no US shipping" and rejects the option for good,
  even when the failure was a CJ outage or rate limit. If every option fails this way the product is paused.
  How many of the 24,761 rejections in the last 7 days were caused by outages cannot be told from the records.
- D. Capacity (new finding). CJ's daily request allowance lets the scan check roughly 2,100 to 3,700 options a
  day, but 34,549 approved options need a check every 24 hours to stay buyable. That is why only 265 of
  4,974 published CJ products can be bought at any moment. This is a business decision, not a defect in the
  fix: see "Owner decisions".

## Held fix (in held work, not released)

| Change | File | Effect |
|---|---|---|
| CJ's definite "withdrawn" answer retires the product once | `src/lib/suppliers/cjHostedWorker.server.ts`, `cjWithdrawn.server.ts` | every open option rejected, switched off, stock 0; one history line; published product paused; never asked about again; nothing deleted |
| Checkout acts on the same answer | `src/lib/bazaarCheckout.server.ts` | shopper is told the product is no longer offered and that no payment was taken; the product is retired at once |
| An unanswered CJ call is never a product failure | `cjHostedWorker.server.ts`, `cjQuotaPause.ts` | outage, rate limit, network fault or used-up allowance: no option rejected, no product hidden or skipped, no retry used up |
| 15-minute pause when the daily allowance is used up | `cjQuotaPause.ts` | one probe every 15 minutes instead of a failing run every minute |

## Test evidence (stand-ins and throwaway database only)

| Suite | Result |
|---|---|
| `src/test/cjWithdrawnWorkflow.test.ts` — one product through outage, recovery, withdrawal, and checkout in each state | 8 passed |
| `src/test/cjQuotaPauseTick.test.ts`, `cjQuotaPause.test.ts` — allowance pause, outage, rate limit, withdrawn | 13 passed |
| `scripts/bazaar-cj-withdrawn/run.sh` — what the shopper is shown in each state (live function text) | 10 passed |
| Removing the "withdrawn" rule makes the two withdrawal tests fail | confirmed |

Not tested against CJ itself: the wording CJ uses for a withdrawn product is taken from the one live answer
seen ("Product has been removed from shelves"). A different wording would be treated as an ordinary error:
nothing is retired, nothing is sold (checkout still refuses).

## Exact production changes required

1. Release the held catalog-scan and checkout code (no database change, no schedule change).
   It can be released alone (files: `cjHostedWorker.server.ts`, `cjQuotaPause.ts`, `cjWithdrawn.server.ts`,
   `bazaarCheckout.server.ts`, `src/routes/api/public/hooks/bazaar-cj-scan.ts`) or with the run-history
   recorder, which needs its own database step first.
2. Nothing else is required to stop sales of withdrawn products.

Optional, each needing its own approval:
- Re-open options rejected "no US shipping" before the fix so they are checked again (a data change; uses
  CJ requests).
- Correct 21 records that are "approved" and "discontinued" at once (already unavailable to shoppers).

## Owner decisions
1. Capacity: publish only as many CJ products as can be re-checked each day, pause new imports until the
   published ones are current, ask CJ for a larger daily allowance, or accept a longer check window than
   24 hours (checkout still asks CJ live before payment either way).
2. Whether new imports or re-checks of published products get CJ requests first when the allowance is short.
