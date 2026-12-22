# New Seller Launch Promotion: starts with the first paid sale — APPLIED LIVE, WEBSITE PUBLICATION REQUESTED

Owner directive, Dec 22 2026 13:59 UTC. The rate stays the one kept on each enrollment (5% for enrollments from Dec 22 2026).

| Rule | Before | After |
| --- | --- | --- |
| Period starts | When staff approve the enrollment | With the seller's first paid sale after approval |
| Length | Exactly 14 days | At least 14 days; with fewer than 15 eligible paid sales after them, until the 15th |
| Limit | $3,000 of eligible merchandise | Unchanged and absolute: it ends the offer inside the 14 days and during an extension |
| Once per verified person or business | Yes | Unchanged |
| Lower tier rate wins | Yes | Unchanged |
| Enrollment approved under the earlier rule | — | Keeps 14 days from approval and its rate |

A completed sale is an eligible successful payment from the first sale on; delivery is not required. It must not be cancelled
or fully refunded, must be real Marketplace or Live merchandise (no PB Hub, PB Bazaar or giveaway), bought by someone other
than the seller or a linked account, with no open dispute and not removed by a fraud review. The Owner confirmed both choices:
the first paid sale itself is charged 5%, and successful payment is what counts toward the 15. The separate $3,000 allowance
still tracks delivered merchandise, with paid sales holding their place until delivery.

## Files
- `schema.sql` — adds three columns to `promotion_enrollments`, four service-only steps, and replaces seven live steps
  (bodies otherwise identical to the live ones in `live-functions.sql`). Removes and rewrites no record. Safe to re-apply.
- `rollback.sql` — restores the seven live steps exactly (hash-checked) and removes the four new ones; keeps the columns and every
  record. Use it only while no enrollment approved under the first-sale rule is active (the earlier steps cannot read its period).
- `live-functions.sql`, `live-hashes.txt` — the eleven promotion steps and their hashes read from the live database on Dec 22 2026.
- `run.sh` — rehearsal on a throwaway local Postgres with the live triggers recreated: `ALL PASS: 26 checks` (`rehearsal-output.txt`).

## Order of release
The website code in the same commit approves an enrollment without an end date, which only the new database check accepts, and the
published website still sends an end date, which only the earlier check accepts. Apply `schema.sql` and publish together.
Nobody is enrolled (0 enrollments on Dec 22 2026), so no seller is affected in between; staff should not approve an enrollment
between the two steps.

## Known behaviour to confirm with the Owner
- Once the 14 days have passed and 15 sales are completed the offer ends; if one of those sales is later refunded or disputed the
  count falls below 15 and the offer is open again until the count returns to 15 or the limit is reached.
- Local Pickup payments count toward the 15 when paid; the hand-over's delivery time is used only for the delivered-sales allowance split.

## Production application verification
Owner-approved Dec 22 2026; applied as `0283_intro_promo_first_paid_sale.sql`, byte-identical to `schema.sql`. The 26-check revised rehearsal passed; 36 focused app tests passed, four desktop pages and the phone terms checked, independent review 0 critical/high. All four new functions refuse anon/authenticated and permit service_role. First-sale columns, min_sales default 15 and rate default 500 confirmed. Orders remained 11 with unchanged fingerprint `0d50a9e935f80a9d47a8b62738763f22`; enrollments remained 0. No real payment or enrollment was created. Website publication requested for pullbidlive.com at commit 8320eceb; deployed wording is not yet confirmed.
