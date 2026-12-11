# Team test copy — setup handover (written Dec 11 2026 in the main project)

This file travels with the code into the Owner's separate copy (remix) of PullBid Live. It tells whoever works
in that copy what to set up. The main project stays untouched: nothing here is done in the main project.

## What the copy is for
The Owner and his team complete real buyer, seller, shipping, Local Pickup and Owner/staff workflows in the
actual screens, with Stripe TEST payments and Shippo TEST labels only. Requirements: memory
`features/team-acceptance-testing.md`; open work: `roadmap.md` ("Owner and team acceptance testing").

## Order of setup (in the copy only)
1. Confirm the copy has its OWN backend: its backend ref must differ from the production ref in
   `src/lib/teamTestEnvironment.ts`. If it is the same, STOP and tell the Owner.
2. Confirm the database structure arrived (tables, steps, rules from `drizzle/migrations`). If it is empty,
   apply the migrations in order there. Never copy production rows.
3. Payments: enable Stripe payments in the copy (test mode only). Do NOT complete go-live there. Check
   `STRIPE_SANDBOX_API_KEY` and `PAYMENTS_SANDBOX_WEBHOOK_SECRET` exist and no live credential exists.
4. Add the server setting `TEAM_TEST_ENVIRONMENT` = `true`. With steps 1 and 3 this lets test payments mark
   orders paid (`teamTestBackend`); it is refused on the production backend and whenever a live credential exists.
5. Re-enter the other service keys the Owner approves for testing (Shippo TEST key, Cloudflare, GIPHY, email).
   Leave real-money and supplier-ordering keys out.
6. Apply the Local Pickup package there (`release-candidates/local-pickup-protection/schema.sql`), switch the
   programme on, wire `activation/pickup-reminders.route.ts`, and load the city/ZIP list with `load-areas.sh`.
6c. Shipping Reserve: after 6b, apply `release-candidates/shipping-reserve/schema.sql`; withdrawals stay off until the Owner switches them on in Owner Finance → Shipping Reserve → Withdrawals.
6d. Shipping Reserve test records: after the team has made at least 12 paid test orders with shipping, run
   `release-candidates/shipping-reserve/team-test-seed.sql` with `-v team_test_copy=yes` (copy only, never production), then open Owner Finance → Shipping Reserve.
6b. Shipping costs: apply `release-candidates/shipping-margin-revenue/migration.sql`, then
   `release-candidates/shipping-shortfall-recovery/schema.sql`; set `shipping_recovery_settings.environment` to
   `test` (test labels) and let the Owner account switch recovery on. Label purchases then record their cost and a
   seller shortfall appears in Seller Hub → Amounts Owed.
7. Create the team's accounts through normal sign-up; give roles through `user_roles` (Owner, Admin, staff,
   approved sellers, buyers). Identity and liveness results there are simulated and must be labelled as such.
8. Seed test listings for every division (Marketplace Buy Now/offer/auction, Live, Vault, PB Hub, PB Bazaar,
   PB Trade, Local Pickup) using bundled or uploaded test photos.
9. Run one purchase per division signed in, through the real screens, and record pass/fail in
   `docs/development/team-test-checklist.md` (guide: `docs/development/team-test-guide.md`).

## Known points to verify first in the copy (not yet proven anywhere)
- Marketplace, Vault-offer and Live payments settling through the signed test notification (in the main
  project test notifications are deliberately ignored, so this path has never run end to end).
- `getStripe()` returns the test-mode client in the copy; steps written for the older Stripe version
  (refunds, transfers) must be exercised and fixed where they differ.
- Seller transfers are omitted for test payments; seller earnings come from the order ledger only.
- Simulated carrier events (accepted, in transit, delivered) must be visibly labelled "simulated".

## Bringing fixes back
Fixes made in the copy are brought to the main project as ordinary code changes after review. Database
changes still need the Owner's separate approval before they touch the main (production) database.
