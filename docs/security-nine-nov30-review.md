# Nine selected security findings — November 30, 2026

## Rule
Private achievements, badges and companion combat stats must not leak. Removed collaborators must lose private-show access. A buyer/seller action must never settle an order or mark inventory sold: only verified payment notification and required accounting may do that. Already paid, refunded, closed and historical records must stay unchanged.

## Result by selected finding

| Finding | Current result | Remaining gate |
|---|---|---|
| `lov_finding_42483b044165923d` secret achievements | Fixed in source: `getRewardsOverview` uses the caller's existing achievement visibility policy and fails on read errors. Viewer-specific Rewards cache prevents cross-session reuse. | Not published. |
| `lov_finding_91a8d45ef72affa0` blocked Arena badges | Fixed in source: `getArenaProfile` checks authoritative two-way visibility before privileged reads, badges read as caller, public roster excludes combat columns. | Not published. |
| `lov_finding_4736e818f687e1ee` opponent stats | Partial source fix: battle/direct/rematch checks blocking; PVP results and new stored rounds use outcome counters, replay projections strip old power without changing records. Public reads select safe fields. | Direct `arena_battles.log` access still exists; separately approved column permission candidate required. Keep finding open. |
| `lov_finding_711d64d22fa089b3` withdrawn private-show access | Playback source now needs participant **and** current accepted host-bound invite/request. Stale participant alone cannot get a fresh token. | Existing room/roster/track policies and withdrawal cleanup require unapplied SQL. Existing signed tokens remain valid until expiry. Keep open. |
| `lov_finding_7e5f2d9bb8a27a98` seller offer completion | Isolated pending-only request contract and service-only atomic test prototype prepared. Current app still settles synchronously. | Approved payment cutover, real provider signature adapter, existing fee/commission integration, full sandbox end-to-end and race tests. |
| `lov_finding_5cd14f073ff60f08` buyer counter completion | Same isolated engine verifies caller/price, remains pending until signed notification and required ledger commits. Current app unchanged. | Same payment cutover gates. |
| `lov_finding_c3c645875d94bf2f` auction completion | Auction and retry contract both remain pending after synchronous success; live operations rejected in the review. Current app unchanged. | Same payment cutover gates; preserve saved-card and failure behavior. |
| `lov_finding_afef26d4298f70f7` promotion pricing | Existing UI expressly offers custom promotion budgets. Server already enforces $1–$500, integer cents, host minimum and derives duration. Review tests preserve $1→5min, $5→15min, $10→25min and custom budgets. | This is not a fixed product price. Finding left active; no unauthorized pricing redesign or irreversible ignore. Any change to fixed packages requires a business decision. |
| `lov_finding_ca81551bd521861e` host-forged sale | Isolated invoker guard denies direct insert/update sale-state changes; service sale requires matching paid buyer/seller/stream order; Vault linkage checked; retained sale trigger verifies payment. | Separately approved queue guard and coordinated settlement cutover; current shared trigger unchanged. |

## Everywhere checked

Read source for each place below; these are not all live end-to-end checks.

- Rewards Center `/rewards`, `getRewardsOverview`, collector progress sync and `claimReward`: achievement exposure fixed only in overview; existing verified progress/claim behavior preserved. Browser overview checked with its auto-sync POST blocked to avoid shared progress writes.
- Arena `/arena`: own roster/stats, opponent discovery, collector search/profile, leaderboards/top trainers, direct challenges, rematches, history/replay, badges, rewards and cosmetics: caller caches keyed by viewer; open profile/result state clears on viewer change. `getPublicCompanions`, `fetchOpponentsCore`, `findOpponents`, `getLeaderboards`, `searchCollectors`, `getArenaProfile`, `getRecentOpponents`, `challengeAndResolve`, `challengeUser`, `getBattleHistory`, `getBattleReplay`, `listMyBadges` read. Public discovery excludes blocked authors and combat columns; owner stats stay owner-scoped. `resolvePvpBattle` keeps private stats for server computation but no longer returns/stores raw power in new PVP rounds. No battle was executed against real accounts.
- Arena PVE/boss resolution: owner-companion/computer-opponent flows read and unchanged; computer stats are not another member's secrets. `ArenaBattleStage` read: outcome counters preserve its numeric round/winner contract. Replay retains historical storage, sanitizes only response.
- Arena feed/comments: `getArenaFeed`, `getFeedComments` already use caller-scoped post/comment reads; enrichment selects identity basics. Like/comment/share writes preserved. Own daily challenges/mission/set reward and cosmetics flows read and unchanged apart from viewer-keyed cache.
- Private Flex playback: `issuePrivateFlexPlayback`, shared token utilities and `/live/$id` playback refresh/participant checks read. New source rejects stale-only participant. `showoff` pre-invites, `useCloudflareCalls` track publication/discovery, participant/track base policies, invite/request withdrawal function and room policy read. Database-dependent siblings are covered by **unapplied** restrictive audience/track policies, serialized withdrawal cleanup and membership+accepted-source helper. Host/public access preserved; no existing membership backfill.
- Live offers: `acceptOffer`, `buyerAcceptCounter`, create/counter-back/cancel/decline/expire functions read. Only accept/counter capture-and-settle paths need the coordinated payment replacement; other commitment/expiry behaviors must remain. Current preview already blocks live offer provider access. No provider calls made.
- Auction `performCharge`, `chargeAuctionWinner`, `retryAuctionCharge`: source read, including buyer ownership, payment-method/provider ownership, fees/tax, intent-first persistence, failed/payment-retry behavior. Existing paid/refunded/cancelled early exits remain; proposed engine never mutates settled records.
- Signed notification `processStripeEvent`: live-only environment gate, existing intent/order binding, inventory validation, accounting, processed-event marker and failure/refund branches read. Existing queue offers lack the proposed pre-capture pending order binding; changing only request status would strand captured payments. Production webhook unchanged.
- Promotion `PromoteCheckout`, `createStreamPromotionPaymentIntent`, `promotionDurationSeconds`, signed promotion fulfillment read. Existing custom-budget behavior is intentional and server-duration derived; no fixed-tier assumption introduced.
- Auction queue direct host writes/policies, `mark_vault_card_sold_on_queue_sold`, paid-order/Vault columns read. Current shared guard is missing; unapplied candidate blocks forged sale and post-sale reassignment, while matching verified service sale succeeds.

## Verification

- Full app suite: 1,022 tests passed, nine pre-existing isolated settlement tests skipped; three additional bearer-validation tests passed afterward.
- Focused actual handlers: 27 passing tests for Rewards, Arena visibility/discovery/replay and fresh private playback authorization.
- Review-only contracts: 37 passing tests. These use a fake gateway, not real Stripe signature or charge verification.
- Disposable local PostgreSQL: withdrawal + sibling acceptance + stale membership; host/accepted/removed/guest room/roster/track reads; forged host insert/update, unpaid service sale, matching paid sale and Vault state; all three pending request kinds, exact amount/environment checks, event/intent retry dedupe, required-ledger rollback; direct historical power reads denied while safe history and stored logs remain. All passed. Concurrent race/provider/network failure testing remains outstanding.
- Real owner browser: phone Rewards overview loaded actual credit balance; Arena collector search opened MeekM and read back its profile (no companions). No page errors or horizontal overflow. Actual blocked-pair and battle flows verified through focused handler tests, not real account mutations.
- Automatic preview compilation: build OK. Basic scan reports no issues in its checks; deep findings are not cleared by that basic result.

## Release state

No migration, permission, payment, provider, storage, production-record change or deployment was made. Release candidates are outside application imports and migration directories. Only the two fully addressed read findings may be marked fixed; partial and unapplied work stays active.

## Authorized isolated revalidation — November 30, 05:57 UTC

The release-state paragraph above describes the earlier review. This follow-up was explicitly authorized for disposable database tests and Stripe **test-mode** payments only.

### Rule
Private battle details stay private; a withdrawn collaborator loses private-show access; only verified payment plus successful required accounting can mark a purchase paid or inventory sold. Paid, refunded, closed and historical shared records remain untouched.

### Executed evidence
- `bash release-candidates/security-nine/run-guards.sh privacy-only` passed: private room/roster/track access, accepted sibling source retention, withdrawal cleanup, stale membership denial, host access, direct historical-log denial, forged host sale denial, unpaid settlement denial and retained history.
- Additional isolated checks prove host track insert/update still work while stale participants cannot publish, and even a matching paid order cannot sell another seller's Vault card.
- `bash release-candidates/security-nine/run-guards.sh stripe-isolated` passed five real-provider tests. Each of seller offers, buyer counters and auctions creates one idempotent sandbox intent, binds it to a local pending purchase **before** authorization/capture, verifies a real 50-cent test charge and real Stripe success event, and stays unpaid/unsold after synchronous capture.
- Real declined-card and extra-verification responses leave local payment and inventory pending/open. Test authorizations that did not settle were cancelled; successful **test** charges/event evidence is retained. No transfers, supplier orders or customer/shared application records were created or changed.
- The Stripe SDK verifies locally signed copies of real provider events, rejects a tampered body, and permits settlement only after verification. **This is not evidence of actual Stripe-signed HTTP delivery**: the fixture uses a randomly generated local signing secret and does not contact the shared webhook.
- Required-ledger failure rolls back paid/sold/event changes. Two separate concurrent PostgreSQL sessions handling the same event produce one settlement, one duplicate response and one ledger row. Attempts to re-prepare a sold source fail without another charge.
- The ordinary review suite also passed 37 tests. The five real-provider tests skip by default; only the explicit disposable-database command enables them.

### Related paths read in this follow-up
| Path or flow | Current compliance and release dependency |
|---|---|
| Arena direct challenge/rematch (`arena.functions.ts`) | Audience checks precede opponent computation; owner history selects safe columns; replay strips historical private power. Direct table log permissions still need separately approved candidate application. |
| Private Flex token issuance (`privateFlexPlayback.functions.ts`) | Requires current participant plus accepted host-bound source, fails on lookup errors; existing tokens can survive until expiry. |
| Private room/roster/track reads and withdrawal function (prepared SQL) | Tested restrictive read/write policies and cleanup in disposable fixtures only; no claim of live enforcement or exact production-schema compatibility. |
| Seller inbox and My Offers | Existing screens call the existing synchronous offer handlers and show success after return. They need processing-state/readback integration before candidate rollout. |
| `acceptOffer`, `buyerAcceptCounter` | Current app still captures and mutates paid/sold state synchronously; isolated replacement tested, not wired to application. |
| Live auto-charge and FixPaymentModal | Still consume `paid` directly from the existing auction handler; processing status, failure/retry UI and signed-result readback must be integrated in isolation before cutover. |
| `performCharge`, `chargeAuctionWinner`, `retryAuctionCharge` | Shared synchronous settlement unchanged; isolated preparation/retry contract uses stable purchase/intent binding. Saved-card replacement after a failed attempt is not yet implemented in the prototype. |
| Managed signed webhook and `processStripeEvent` | Managed webhook verifies signatures and excludes ordinary sandbox payments from shared fulfillment. Legacy live fulfillment and fee/commission integration remain unchanged. No shared webhook edits. |
| `acceptQueueOffer` | Delegates to the current synchronous seller acceptance; requires the same coordinated future adapter cutover. |
| `buyNowQueueItem` | Additional sibling gap: creates an unpaid order then directly marks queue sold. Left unchanged under isolated selected-finding scope; extension requested. Queue-guard rollout must not silently break this flow. |
| Existing Vault sale trigger migration and prepared replacement | Existing trigger marks linked Vault sold from queue state; isolated replacement validates paid order and seller ownership. No shared trigger execution or change. |

### Remaining limits
These tests validate the isolated adapter/prototype, **not a completed app payment replacement**. Real signed webhook delivery, original saved-card/offer authorization reuse, failure/expiry/replacement-intent lifecycle, original fee/tax/weekly commission allocation, sibling offer cancellation, host/buyer processing UI, exact shared-schema compatibility and provider/network races still require implementation and end-to-end testing in an isolated app environment. The local ledger uses synthetic zero commission; it is not the production allocator.

No shared SQL, settings, permissions, payment records, live charges, supplier fulfillment or publication changed. The three database-dependent findings and three payment findings remain open; applying/publishing still requires separate approval.