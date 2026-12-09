# Unified emergency continuation — current evidence

The original approved directive and preceding corrections are kept verbatim alongside this progress record. This is not a completion report; the consolidated project remains open.

## Implemented and checked
- Home Community desktop cards measured 560 × 320px; phone cards measured 94% of available rail width with consistent approximately 392px heights after controls loaded. Announcement photos 120px, larger typography and controls. Existing engagement implementation retained. Desktop start/end disabled arrows and stationary positions checked; desktop/phone document overflow zero, no page errors.
- My Store top/search/More links now use the same canonical storefront. Management destinations remain separate. Canonical navigation unit test passes.
- Storefront Trade uses privacy-reviewed public Vault projection instead of a browser base-table read; includes active Marketplace trade listings, deduplicates linked items, opens exact details, passes Vault item id into existing proposal builder. Real Jolteon detail opened at desktop and phone sizes. Category attribute tests pass; Marketplace-only proposal currently opens the existing builder without a preselected Marketplace asset (underlying builder supports Vault ids only), so exact-asset proposal integration remains partial.
- GIPHY Community composer: actual 24-result provider search, selectable preview, caption and account-bound draft, server PG-13-or-lower verification, idempotent submission. A temporary member posted successfully; database confirmed approved post and chosen GIF. Feed captions render GIFs separately from text. Test post subsequently soft-deleted through UI.
- Private shared post: sent through actual message screen to second temporary member; card read back, author edited through Feed UI, receiver updated without reload; author deleted through Feed UI, receiver became unavailable. DOM evidence passed. Captured close-up images were blank, so do not describe these screenshots as visual proof. Personal-post source hints and periodic fresh authorization added; listing/order context refresh added but not exercised cross-account yet.
- 85 targeted tests passed across 11 files: navigation, category trade detail, GIF rules, listing counter, accepted-offer order/total/release, sharing/server authorization, photos and group shared links. Latest harness build OK.

## Sensitive findings — no historical order changed
- PB-001000: cancelled/paid; paid_at recorded, shipped_at recorded, one payment_paid event for $10. No stored provider payment or charge id. Earlier claims that this was proven uncaptured/unshipped were wrong. Keep unchanged pending full reconciliation.
- PB-001005 and PB-001015: pending/failed, no recorded paid/shipped/delivered timestamps or payment/charge ids.
- PB-001045: pending/failed in app, but provider sandbox metadata matched a succeeded $10.61 intent and captured, unrefunded $10.61 charge. Earlier claim of no capture was wrong. Keep unchanged; sandbox money must never rewrite production accounting automatically.
- PB-001069: pending/failed $2.80, no recorded payment ids or fulfillment; expired offer reference retained.
- Order-linked revenue/payout/refund/recovery/dispute reads found no rows except PB-001000 payment_paid event. Provider checks covered live and sandbox intent/charge/transfer metadata in bounded date windows. No live matches; this is NOT proof no historical liability exists, especially other/legacy provider accounts or delayed payments. Conditional approval requires stronger evidence before corrections. No refunds issued.

## Open requirements and dependencies
- Genuine private multiparty group calls: existing SFU can be reused, but remote track pulls lack group/call authorization boundary. Need isolated reviewed call/session/track lifecycle with provider-side revocation; no unsafe activation or Flex security relaxation. Credential presence is not validity. Native permissions declared but physical/native compatibility unverified.
- AI presentation reuse: approval supersedes prior Vault-only rule within this scope, two authentic photos remain mandatory; implementation not yet done. New generation remains off.
- Live-show paid/free/organic rank: existing paid promotion fields/packages discovered (earlier statement no promotions existed was inaccurate); free eligibility/source still must be established without inventing prices or policy.
- All-channel Vault acquisition, Bazaar, repair/retry, pickup receipt and staff-verified return possession remain open. Existing untracked receipt flow found; never use payout timeout as possession evidence. Reviewed additive changes and isolated rehearsal required.
- Recently Sold latest delivery/receipt condition is approved scope but live projection unchanged pending isolated rehearsal.
- Complete two-account counteroffer and accepted-offer sandbox payment/expiration/inventory integration still open; unit tests are not end-to-end payment proof.
- Shared personal media privacy/block/moderation changes and shared listing refresh still need two-account checks. Group calls and physical/native devices remain untested.
- Prior PB Hub/Discover Live/page requirements and every earlier outstanding consolidated item remain included; this work does not mark those fully complete.
- Real seller sales, Reserve and Rewards remain off. No production schema changes, financial activation, real customer charges or publishing performed.
