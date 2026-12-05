# CJ catalog: daily request limit and how the scan shares it (Dec 5 2026)

## The limit (read-only figures from the shared database, Dec 5 2026 00:35 UTC)
| Fact | Number |
|---|---|
| Published CJ products | 4,974 |
| Approved CJ options on them, each needing a CJ check every 24 hours to stay buyable | 34,549 |
| CJ option checks the daily request allowance actually pays for | 2,100 to 3,700 per day |
| Published CJ products a shopper could buy at that moment | 265 |
| New CJ products imported per day | 4,500 to 8,400 |

The allowance covers roughly one tenth of the checks the published catalog needs. No ordering of the scan
can close that gap; only a larger CJ allowance, a smaller published catalog or a longer check window can.
Those remain owner decisions and none of them is made here.

## What protects shoppers (unchanged)
- An option is offered only when CJ confirmed it within the last 24 hours; otherwise it shows as not available.
- Checkout asks CJ again before any order, stock hold or payment exists.

## What the scan does now (capacity-aware, nothing removed)
Before: never-checked drafts always went first. With thousands of new imports a day, listed products were
never re-checked, so almost the whole published catalog showed as unavailable.

Now (`nextToQualify` in `src/lib/suppliers/cjHostedWorker.server.ts`, rule `qualifyTurn` in `cjQualify.ts`):
- Listed products and new drafts take turns, starting with the listed product whose check is oldest.
- If one kind has nothing waiting, its turn goes to the other, so no request is left unused.
- Importing new products continues exactly as before. No product is unpublished, hidden, deleted or rejected
  by this ordering. A product is retired only on CJ's definite "removed from shelves" answer.
- When CJ says the allowance is used up, the scan stops at once and tries one request every 15 minutes.
- An unanswered CJ call (outage, rate limit, used-up allowance) is never recorded against a product.

Effect to expect: about half of each day's checks go to keeping listed products buyable. The number of
buyable products at any moment stays limited by the allowance (a few hundred), not by the scan.

Tests: `src/test/cjCapacityTurns.test.ts` (4), `cjQuotaPauseTick.test.ts` (10), `cjWithdrawnWorkflow.test.ts` (8).

## Owner decisions still open (not made by this change)
1. Ask CJ for a larger daily allowance, or
2. limit how many CJ products are published to what can be re-checked daily, or
3. accept a longer check window than 24 hours (checkout still asks CJ live before payment).
