# Controlled merge preparation — Team Testing → Live Bid Connect (Dec 15 2026)

Status: **prepared, not executed.** Nothing in Live Bid Connect, pullbidlive.com or the production database was changed from this project (it cannot be: Team Testing has read-only access to the other project's code and no access to its database). No production payments were activated.

Compared: Team Testing HEAD (this repository) against the Live Bid Connect unpublished draft, read-only snapshot at commit `7c00af01`. The currently published pullbidlive.com build and the production database could not be inspected from here; both comparisons are the first step of the merge inside Live Bid Connect.

## 1. Headline finding
Team Testing is a superset of the Live Bid Connect draft for every area in the 14-section request. Live Bid Connect holds **older copies of the same files**, not competing implementations, so there is nothing to rebuild and no duplicate feature to choose between — with the four exceptions in section 3.

## 2. Area-by-area decision (keep the most complete, secure, verified version)
| Area | Live Bid Connect draft | Team Testing | Keep |
|---|---|---|---|
| Store design + Store Editor | Same `store_appearance` table and save functions (its migration 0199); no page wallpaper, no Save Draft/Preview/Publish split, no real save errors | Adds wallpaper, draft/publish separation, announcement option, preview refresh | Team Testing |
| Profile design | Saves layout and cover position only; no draft, no published look, no background | `personal_appearance` (draft + published look), `personal_wallpapers`, visitor projection reads published look only | Team Testing (add a size limit on the two JSON columns when re-authoring) |
| Messages | Three tabs (Chats, Requests, Groups); request acceptance is a direct table update | Two tabs with groups merged, one shared unread count, `accept_message_request` (block check, declined check, first message copied once) + identity guard (migration 0088) | Team Testing |
| Group chat | Tables and limits exist (its migrations 0152, 0153, 0155, 0188) | Same tables; reads limit through the RPC | Team Testing code, **Live Bid Connect data untouched** |
| Notifications | Hard delete of a notice, with a browser-side "clearable" check | Hide (`dismissed_at`), Mark All as Read, Clear All; records never deleted | Team Testing |
| Profile picture sync | Not present | Database propagation + one change signal across tabs and devices | Team Testing |
| Seller identity on cards | Name only, no badges | Picture/logo, @username → profile, shop → store, Verified/Trusted, one batched public read | Team Testing |
| Site appearance | `/appearance` (layout only), `member_synced_state` exists | Adds colours, backgrounds, glow, Dark/Light/Auto | Team Testing |
| Owner tools | — | launch-readiness, PB Hub, seller preview, test shipping, withdrawals, pickup safety (6 routes) | Team Testing |

## 3. Things that exist only in Live Bid Connect — must NOT be overwritten blindly
1. `HomeQuickAccess` (homepage Quick Access) and `personalizationChoices` — named in the approved merge list ("Quick Access and customizable homepage layout"). Team Testing's homepage does not render it. **Combine:** keep Team Testing's homepage and re-attach Quick Access.
2. The Live Bid Connect colour palette in `styles.css` (navy/emerald) differs from Team Testing's black/gold. The Owner has since confirmed black and gold as the official default, so Team Testing's palette is kept; neither project contains anything named "Luxury Neon" — the homepage visible in Lovable Preview must be compared on screen before `index.tsx`/`styles.css` are replaced.
3. Profile picture upload: both projects run the same automatic image check before a picture is saved (Team Testing: `src/lib/uploadTasks.ts`, verified by reading the code Dec 15). Nothing to re-attach.
4. Eleven test files that exist only in Live Bid Connect (vehicle lock, security follow-ups, pickup centre, order addresses, personal photo privacy) are kept.

No route exists in Live Bid Connect that is missing from Team Testing.

## 4. Database changes required in Live Bid Connect
The two migration histories do not share file names: Team Testing 0000–0011 are a squashed copy of the Live Bid Connect schema, and **0012–0088 (77 files) are all new to Live Bid Connect**, not only this week's. They must be re-authored as new forward migrations numbered after 0199; Team Testing's numbers and journal must not be copied.

| Team Testing migration | Purpose | Conflict check against Live Bid Connect files |
|---|---|---|
| 0021 | `personal_wallpapers` | Absent there; required before 0086 |
| 0058 + 0067 | `accept_message_request` (+ beta check) | Function absent there; port the function (the pickup part of 0058 belongs to the Local Pickup port) |
| 0083 | `notifications.dismissed_at` | Column absent; additive and guarded |
| 0084 | Avatar propagation, `public_seller_cards`, `search_marketplace` channel filter | All referenced columns exist; `search_marketplace` must not be redefined afterwards |
| 0085 | Live updates for `message_requests` | Guarded |
| 0086 | `personal_appearance` | Absent; add JSON size/shape limits |
| 0087 | `appearance` kind in `member_synced_state` | Same constraint name and values exist (its 0144) |
| 0088 | Message-request identity guard, pending live-request pictures | New; no name clash |
| new | Store design announcement objects (`store_events`, `store_design_announce`, three `store_appearance` columns, `store_appearance_announce_next`) | Present in Team Testing's baseline but in **no** Live Bid Connect migration file — check the production database first; they may have been created there directly |

All are additive (new tables, columns, functions, triggers). None drops or rewrites member data. Each must be rehearsed on a copy before the Owner approves applying it to production.

## 5. Requirements that depend on the production database (carried forward)
- Recover the original conversation between **@MeekM and @TheOnePieceShop** and any other conversation lost the same way. Method to run inside Live Bid Connect, read-only first: list `message_requests` with status `accepted` and a non-empty request message where no `direct_messages` row exists between the two members with that text; show the list to the Owner; then insert only the original request message with its original sender, recipient and timestamp (the same rule `accept_message_request` applies). Nothing is invented and deleted conversations are not restored.
- Check whether any production `message_requests` row was edited or self-accepted before the 0088 guard (rows whose sender name differs from the sender's account name, or accepted requests the recipient never answered).
- Backfill of profile pictures into existing Stories/live rows (0084 does this once).
- Existing store and profile designs: confirm they load unchanged after the port (tables are extended, not replaced).

## 6. Order of work inside Live Bid Connect
1. Backups (code snapshot + database export) and written rollback plan.
2. Compare production database objects with section 4.
3. Port dependencies (0021, 0058/0067, Local Pickup set, security set 0077–0082), then 0083–0088, then the store announcement migration — each rehearsed in isolation.
4. Bring code across: shared rules first, then components, then pages; regenerate database types.
5. Re-attach the three Live Bid Connect-only items in section 3.
6. Run the regression suite, the browser checks listed in `docs/verification/platform-repairs-verification-2026-12-15.md`, and a fresh security scan there.
7. Owner approval before any production-impacting migration or publication.

## 7. What must never cross
Test accounts, test orders, sandbox payment keys, the temporary verification listing, Team Testing storage files and any Team Testing database rows.

## 8. Access rules to preserve in the merge (Owner decision, Dec 15 2026 15:02 UTC)
- PullBid Live is a regular public website: visitors browse, register, verify their account and sign in without a beta invitation.
- Beta invitations gate only participation in the private testing program.
- Designated tester accounts and their test activity stay private and isolated from regular members; testers keep what they need to test.
- Seller approval, payment safeguards, account permissions and security protections are unchanged.
- Public functionality is never closed merely to clear a scan warning; public access is confirmed intentional and confidential data is confirmed protected instead.

Current state in Team Testing (not yet changed): signed-out visitors browse freely; a signed-in member who is neither staff nor admitted still meets the "Private Beta" screen, and messaging plus signed-in server actions require admission (`beta_runtime_config.enabled`, `security_beta_actor_allowed`, `beta_account_grants`). One existing server-side setting (`beta_runtime_config.enabled = false`) admits every active signed-in member consistently in the screen, the database rules and the server checks.

Not built anywhere yet: a tester designation that hides tester accounts and their listings, posts, shows and messages from regular members. Until it exists, opening sign-in to everyone would let regular members see test activity. In Team Testing, sign-up verification emails to non-Owner addresses are also blocked by the Owner's email rule.

## 9. Password recovery correction to carry into the merge (Dec 15 2026 16:30 UTC)
- Files: `src/lib/recoveryLink.ts`, the recovery listener in `src/routes/__root.tsx`, `src/lib/email-templates/recovery.tsx`, tests in `src/test/masterRepairPhase1.test.ts`. No database change.
- Rule: a recovery link opening on any page reaches the new-password form; the form still opens only for the session that link carried.
- In Live Bid Connect, confirm the sign-in service's allowed return addresses include `https://pullbidlive.com/reset-password`, and keep the existing email sender configuration unchanged.
