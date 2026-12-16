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

## Stripe test notices in the copy: two destinations, two signing secrets (added Dec 12 2026)

Stripe signs payments on the Owner's own account and seller-account events with different secrets, because they are
two destinations. The copy's address for both is `/api/public/stripe/test-webhook` on the copy's own host
(`https://project--<copy project id>-dev.lovable.app`). The existing destination on the main project (ending TaVl)
is not changed and not reused.

| Destination in Stripe TEST mode (account ending cKUh) | Events from | Secret name in the copy |
| --- | --- | --- |
| Payments | Your account | `STRIPE_TEST_PLATFORM_WEBHOOK_SECRET` |
| Sellers | Connected accounts | `STRIPE_TEST_WEBHOOK_SECRET` |

Event lists are in `src/lib/testWebhookSource.ts` (PLATFORM_TEST_EVENTS, CONNECTED_TEST_EVENTS). The address tries
each stored secret, and then refuses a notice that its destination could not have sent (a payment notice signed with
the seller secret, or the reverse); the same value under both names is refused. Check: `scripts/journeys/webhook_sources.py`.
In a draft, Stripe cannot reach the address, so the payment secret there is a local value in `.env.local`.

## Bringing the Critical Launch draft into the copy without accepting it (added Dec 12 2026)

A copy (remix) holds the main version only. The package in Files, "team-test-copy", carries the draft on top of it:
`draft-code.patch` (all code except database changes), `migrations/` (the draft's database changes, numbered in
order, applied one by one with the migration tool) and `README.md` (steps and checks). It is rebuilt by
`scripts/team-test-copy/build.sh` and was checked to apply cleanly to the main version it names.

## Standalone bundle for a NEW project (added Dec 12 2026, replaces the remix route)

Lovable refuses to remix a project that has payments switched on, so the copy is made by import instead: a new project
named "PullBid Live - Team Testing" created from the bundle in Files (`pullbid-live-team-testing.zip`) through the
dashboard's + menu, Import project to Lovable, Upload code (limit 250 MB). The bundle's `START-HERE.md` is the
authoritative setup guide there; the remix package above is kept only as a record.

- Built by `scripts/team-test-bundle/build.sh` from the committed draft: an allow-list of app folders (no rehearsal
  packages, older documents, one-off scripts, env files or phone-app build files), `database/baseline` (this draft's
  complete structure in ordered parts for an empty backend, ending with exact permissions), `database/fixtures`
  (settings, one PB Bazaar example product, and a team accounts file that gives roles to people who have signed up) and
  `database/history` (names and dates of the changes the baseline contains). `drizzle/migrations` is empty in the bundle
  so older changes are never replayed.
- `scripts/team-test-bundle/scan.py` stops the build on any credential, real address or real account name;
  `verify_schema.sh` rehearses baseline and fixtures on a throwaway empty database and compares counts and permissions
  with the draft.
- New settings in the copy: `TEAM_TEST_PUBLIC_ORIGIN` (the copy's own address; test payment returns go there instead of
  pullbidlive.com). Texts, push alerts, supplier orders and real carrier labels are refused outside the app's own backend
  by `outboundBlocked` / `carrierKey` in `src/lib/teamTestEnvironment.ts`, whatever keys are stored.
- Not proven until the import is done: the baseline on a real new backend (file areas and sign-up steps need the
  backend's own permissions), the backend functions deployed there, and a genuine Stripe notice round trip.
