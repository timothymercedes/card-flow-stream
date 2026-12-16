# PullBid Live - Team Testing: standalone bundle

Read this whole file before changing anything. It is written for whoever sets up the NEW project (person or assistant).

## What this is
A complete, standalone copy of the PullBid Live web app (main version plus the Critical Launch Readiness draft), for one
purpose: the Owner's team tests real buyer, seller, shipping and staff workflows with TEST payments and TEST labels only.

It contains: all app code, assets, configuration and the dependency list; the complete database structure for an EMPTY
backend (`database/baseline`); example data (`database/fixtures`); the list of applied database changes
(`database/history`). It contains NO customer, seller, order or money records, no keys, and no connection to the live app.

## Rules that must not be broken
1. This goes into a NEW, separate project named **PullBid Live - Team Testing**. Never into the main PullBid Live project.
2. Keep the app as it is. Do not redesign, rebuild or "migrate" features, do not replace sign-in, payments or shipping code,
   and do not change the stack (TanStack Start, already in this archive). Preserve every business rule.
3. Never add a real-money or production key (list under "Never store" below). Never copy rows from the live app.
4. Do not publish this project to a custom domain. The team uses its lovable.app address.

## Import (Owner)
Lovable dashboard -> the **+** button in the prompt box -> **Import project to Lovable** -> **Upload code** -> choose this
ZIP -> **Start import**. Upload limit: 250 MB; this ZIP is far below it. (A project with payments switched on cannot be
remixed, which is why the copy is made by import.) If your account does not show "Import project to Lovable" yet, create an
empty project, attach this ZIP in its chat and say: "Follow START-HERE.md in the attached archive."

## Setup order (in the new project only)
1. **Own backend.** Switch on Lovable Cloud. Confirm the backend is NOT the one named `PRODUCTION_BACKEND_REF` in
   `src/lib/teamTestEnvironment.ts`. If it is the same, STOP.
2. **Database structure.** Apply every file in `database/baseline/` in the order of `database/baseline/ORDER.txt`, one at a
   time, each as its own database change, byte for byte (the migration tool's `source_path`). Stop at the first failure and
   report it; never skip or rewrite a file. Notes:
   - `drizzle/migrations` is intentionally empty: the baseline IS the whole structure. Do not replay older changes.
   - `10_file_areas.sql`: if the backend refuses it, create the same file areas with its own file-area tool from
     `database/baseline/FILE-AREAS.json` (same names, public/private setting and limits), then continue with file 11.
   - `12_exact_permissions.sql` must be applied last: a new backend opens new tables to visitors by default, and this file
     closes that and grants exactly what the app expects.
   - Afterwards compare with `database/baseline/EXPECTED-COUNTS.json` (tables, functions, triggers, access rules, indexes).
   - Regenerate the database types file if the project keeps one; `src/integrations/supabase/types.ts` already matches.
3. **Example data.** Run `database/fixtures/01_settings_and_example_catalog.sql` once (settings every screen expects, one
   PB Bazaar example product; no people).
4. **Settings (test values only)** - see the table below.
5. **Backend functions.** Deploy the functions in `supabase/functions` (card lookup, prices, scanner, help chat).
6. **Stripe TEST notices** - see "Stripe" below.
7. **Team accounts.** Each tester signs up on the test site with an inbox they can open. Then edit the list in
   `database/fixtures/02_team_accounts.sql` and run it: it gives Owner / Admin / Support / approved seller / buyer roles.
   It refuses to run while a placeholder address is left.
8. **Check** - see "Checks" below. Then follow `docs/development/team-test-guide.md` and record results in
   `docs/development/team-test-checklist.md`.

## Settings to store (Project Settings -> Secrets). Test values only.
| Name | Value | Needed for |
| --- | --- | --- |
| `TEAM_TEST_ENVIRONMENT` | `true` | lets TEST payments mark test orders paid (refused on the live backend) |
| `TEAM_TEST_PUBLIC_ORIGIN` | this project's own address, e.g. `https://project--<new project id>-dev.lovable.app` | returns shoppers to this copy after a test payment, never to pullbidlive.com |
| `STRIPE_TEST_SECRET_KEY` | Stripe TEST secret key of the Owner account (ending cKUh), starts `sk_test_` | all payment steps |
| `STRIPE_TEST_PUBLISHABLE_KEY` | Stripe TEST publishable key of the same account, starts `pk_test_` | payment forms |
| `STRIPE_TEST_PLATFORM_WEBHOOK_SECRET` | signing secret of the NEW "Your account" destination (step 6) | payment notices |
| `STRIPE_TEST_WEBHOOK_SECRET` | signing secret of the NEW "Connected accounts" destination (step 6) | seller and payout notices |
| `SHIPPO_API_KEY` | Shippo TEST key, starts `shippo_test_` (a live key is ignored here) | rates and test labels |
| `TEST_EMAIL_RECIPIENTS` | the team's own inboxes, comma-separated | the only addresses app emails may go to |
| `CRON_SECRET` | any new random value | scheduled jobs, if the team tests them |
| Optional | `GIPHY_API_KEY`, `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_STREAM_API_TOKEN`, `CLOUDFLARE_STREAM_SIGNING_JWK`, `CLOUDFLARE_STREAM_SIGNING_KEY_ID`, `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`, `PSA_API_TOKEN`, `GEMRATE_API_KEY`, `SHOPIFY_STORE_DOMAIN`, `SHOPIFY_STOREFRONT_PRIVATE_TOKEN` | GIFs, live video, sign-up check, grading lookups, PB Bazaar catalog (read-only) |

**Never store here:** `STRIPE_SECRET_KEY`, `STRIPE_LIVE_API_KEY`, `STRIPE_PUBLISHABLE_KEY`, `STRIPE_WEBHOOK_SECRET`,
`PAYMENTS_LIVE_WEBHOOK_SECRET`, `LIVE_SELLER_SALES_RELEASED`, `PERSONAL_PROFILE_VISITORS_RELEASED`, `TWILIO_API_KEY`,
`TWILIO_FROM_NUMBER`, `FCM_SERVICE_ACCOUNT`, `VAPID_PRIVATE_KEY`, `CJ_API_KEY`, `CJ_ORDERS_ENABLED`, a Shippo live key,
or the live app's database keys. With a real-money Stripe key present, test payments refuse to settle.

## Stripe (TEST mode of the account ending cKUh; nothing existing is changed)
Create two NEW destinations, both pointing to
`https://project--<new project id>-dev.lovable.app/api/public/stripe/test-webhook`:
1. **Payments** - events from **Your account**: `checkout.session.completed`, `checkout.session.async_payment_succeeded`,
   `checkout.session.async_payment_failed`, `payment_intent.succeeded`, `payment_intent.payment_failed`,
   `payment_intent.canceled`, `charge.refunded`, `charge.dispute.created`, `charge.dispute.updated`,
   `charge.dispute.closed`, `refund.created`, `refund.updated`, `refund.failed`.
   Store its signing secret as `STRIPE_TEST_PLATFORM_WEBHOOK_SECRET`.
2. **Sellers** - events from **Connected accounts**: `account.updated`, `capability.updated`, `payout.paid`,
   `payout.failed`, `payout.canceled`, `payout.updated`. Store its signing secret as `STRIPE_TEST_WEBHOOK_SECRET`.
The two secrets must be different values. Leave the existing destination ending TaVl, and every live destination, untouched.
The exact lists the app accepts are in `src/lib/testWebhookSource.ts`.

## What is blocked in this copy, whatever is stored
- Real payments: real-money payment clients exist only on the live site's own addresses (`src/lib/connectStatus.ts`).
- Texts and push alerts: never attempted outside the live backend (`outboundBlocked`).
- Supplier orders (CJ): never placed outside the live backend, even with ordering switched on.
- Real carrier labels: only a Shippo TEST key is accepted (`carrierKey`).
- Emails: only to addresses in `TEST_EMAIL_RECIPIENTS`. (Sign-up confirmation emails come from the backend itself and go
  only to the person signing up.)
Rules and tests: `src/lib/teamTestEnvironment.ts`, `src/lib/teamTestOutbound.test.ts`, `src/lib/teamTestEnvironment.test.ts`.

## Checks
1. Build: the project builds with no errors. Unit tests: `bunx vitest run --maxWorkers=2` (see VERIFICATION.txt for the
   result recorded when this bundle was made, and for the tests that were left out with their reason).
2. Database: counts equal `EXPECTED-COUNTS.json`; a visitor who is not signed in cannot read `profiles` or `orders`.
3. Stripe: "Send test event" to each destination answers 200; a payment event signed with the seller secret answers 400.
4. One test purchase per division through the real screens, signed in as a test buyer, with card 4242 4242 4242 4242.

## Known limits of the copy
- Share links, QR codes and some email links are written with the pullbidlive.com address on purpose; in the copy, open the
  same path on the copy's own address instead.
- Sign in with email and password. Google/Apple sign-in and the phone apps belong to the live site and are not set up here.
- Logos and artwork load from the app's public asset storage; nothing private is stored there.
- Rehearsal packages, older handover documents and one-off scripts stay in the main project; they are not needed to run the app.
