# Nine-finding scan follow-up (Nov 29, 2026)

Scan read: agent_security_v2 v1.94, timestamp 2026-11-29T17:54:25Z, `up_to_date: false`.
Base commit before this work: `69a19193`. No production SQL, storage, provider or publish action was taken.

## Why the count rose from 8 to 9
Not regressions. The scanner keeps findings from earlier runs (created 15:42, 17:05 and Nov 20) and added
three newly surfaced paths at 17:54 (card matches, profile look, stream withdrawal). The Nov 20 seller-address
finding was already open. Two findings (unpublished catalog, Bazaar signed links) cite code removed in
`e222e994`; they persist because the published app and the production database still run the old code/policies.

## Per finding
| # | Finding | Scanner evidence | Root cause | Fix | Status |
|---|---|---|---|---|---|
| 1 | Suspended admin grants roles (Critical) | prod `admin_assign_role` uses `has_role` only | DB function has no actor-status check; direct RPC bypasses UI | Prepared in `release-candidates/security-eight/0072_security_eight.sql` (`security_actor_active`, owner/admin hierarchy, row locks); app middleware `enforceActiveAccount` | **Open** until 0072 applied |
| 2 | Members alter shared card matches | `cardIdentity.functions.ts` → `masterIdentity.server.ts:129` admin update | Caller-supplied `provider_keys`/fields patched shared rows | Source: keys derived from caller's own Vault card, kept only if in server-written `card_price_history`/`pokemon_cards` and unmatched elsewhere; members never patch descriptive fields, external ids or confidence. Tests: `masterIdentityTrust.test.ts` | Fixed in source; live after publish |
| 3 | Private profile design settings readable | `profileLook.functions.ts` admin read by any id | Projection returned layout/cover for any account | Returns only an approved public store's https logo; layout/cover read owner-only elsewhere. Tests: `profileLookAccess.test.ts` | Fixed in source; live after publish |
| 4 | Stream access kept after withdrawal | invite update policy + prod `is_stream_staff` | Moderator row from acceptance survives invite withdrawal; invitee can re-accept | Prepared in 0074 (grant_source, `is_stream_staff` requires accepted invite + participant for collaboration grants, invite transition guard, restrictive mod-chat policy) and 0076 (`can_see_mod_chat`). App rechecks on every read/realtime hint | **Open** until 0074/0076 applied |
| 5 | Extra break slots | prod insert policy on `break_slots` | Policy checks a paid order but not that it paid for that slot | Prepared in 0075 (revoke direct INSERT, atomic `claim_break_slots`) + 0076 | **Open** until 0075/0076 applied |
| 6 | Bazaar photos after suspension | old `signPublicBazaarMedia` 3600 s signed link | Reusable signed links | Source already per-request proxy (`ProtectedImage`, `/api/secure-media`); 0072 adds restrictive storage read gate so clients cannot mint signed links | Source fixed; **open** until 0072 applied + publish |
| 7 | Former team keeps private photos | `BazaarImage.tsx` signed link; storage policy for staff | Staff can mint long-lived signed URLs directly from storage | Same as 6 | Source fixed; **open** until 0072 applied + publish |
| 8 | Seller address shared for quotes | `shippo.functions.ts` caller-chosen `sellerId` | Any approved-or-not seller id accepted | Input now a quote context (public active listing, caller's own orders, or self); seller derived server-side, must be approved; carrier receives only city/state/zip/country; access logged without address. Tests: `shippingQuoteAccess.test.ts` | Fixed in source; live after publish |
| 9 | Unpublished catalog visible | old `getComingSoonProduct` admin read | Draft teaser used admin client | Already returns nothing since `e222e994`; prod RLS shows published+active-store only to the public | Fixed in source; live after publish |

## Limitations
- Already downloaded images, screenshots, and carrier-side copies cannot be revoked.
- Signed links issued before 0072 last until they expire (max 1 h for app-issued ones; links minted directly by staff can be longer).
- Seller authorization for quotes is "approved seller with a public listing or an order"; there is no separate opt-in column (adding one needs a schema change).
- The deep scan could not be re-run from this session; rerun it from the Security tab after the migrations and publish.
