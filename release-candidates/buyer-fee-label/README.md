# Owner-only fee name setting — APPLIED LIVE Dec 17 2026 (migration 0257, Owner-approved, body identical to apply.sql)

Owner decision: keep "Card processing" until Stripe and legal counsel confirm; the name must be an Owner-only setting, with compliance approval before activation.

apply.sql adds one settings line (default "Card processing"), its history, a public read of the name only, and an Owner-only
change step that refuses "Buyer Platform Fee" without a written compliance record. No fee, rate, counter or order is touched.
run.sh rehearsal: ALL PASS (rehearsal-output.txt). rollback.sql returns the name to "Card processing" and keeps the records.

After approval: screens, receipts, pricing pages, Seller Hub and Owner Finance read the name from buyer_fee_label(); an Owner
control is added in Finance. Until then every screen says "Card processing".
