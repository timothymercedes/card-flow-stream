# Independent Store Design Studio — Nov 29, 2026

## Implemented in this code-only revision
| Requirement | Actual implementation and limit |
|---|---|
| Full independent studio | Removed duplicate basic form/direct banner save. Logo shortcut opens the full store studio. Personal profile save adapter is unchanged. |
| Logo/banner | Existing validated image picker, local crop/zoom/pointer/keyboard positioning, remove/reset and responsive preview retained; immutable owner-folder cropped JPEG saves remain on existing storage paths. No permissions widened. |
| No personal-avatar substitution | A store without a logo now shows a designed store icon, not the personal avatar. Seller identity still links separately to the personal profile. |
| Owner save | New authenticated `saveStoreBranding` accepts a strict store-only allowlist; derives target exclusively from verified session; rechecks selected public Marketplace listing ownership/eligibility; scopes new media URLs to the caller's existing branding folders; independently reads back all submitted fields. No admin/service-role bypass. |
| Identity | Description, accent, supported social URLs and ordered featured IDs save via that handler. Shop name preview is limited to 30 characters; “Manage shop name” links to the existing rules-controlled Settings workflow. Name is deliberately not directly written by the studio. |
| Style/navigation | Added editorial/clean typography preview and reorder controls for all six commerce destinations, with Shop permanently first. Existing height/layout/logo placement/background/overlay/grid/ratio/rail previews retained. These additional appearance options remain preview-only, reset after save/reload, and are not silently claimed persistent. |
| Contrast | Custom accent is a decorative edge, not arbitrary text color; readable text uses existing semantic tokens. Product preview images use contain treatment. Phone product preview stays two columns. |
| Feedback | Save progress, failures, independent read-after-write confirmation, cancel, reset-to-saved and defaults retained. |

## Division page audit
| Division | Route/data/presentation | Guardrails |
|---|---|---|
| Individual Marketplace seller | `/seller/$username`, public Marketplace listing projection, seller shop identity, six tabs | Real listing cards/discovery retain Buy Now, Make Offer and Auctions. No checkout/accounting/payment files changed. `/store/$username` remains a redirect alias. |
| PB Store | `/shop`, PullBid-owned TCG/cards/collectibles identity | Catalog currently closed; no fake purchasable inventory, retail bids, offers or auction timers added. No seller or Bazaar inventory merged. |
| PB Bazaar | `/bazaar`, dedicated safe Bazaar product/store reads and `/bazaar/cart` with `BAZAAR_CART_KEY` browser storage | Separate general-merchandise catalog, cart and order engine remain intact; fixed-price product/variant presentation. No seller-studio settings or Marketplace inventory imported. |
| Personal/account | `/@username` and private `/profile` | Editorial social profile and private account management stay separate; store writes never include personal avatar, cover/layout or social identity fields. |

## Verified evidence
- Full suite: **581 passed; 9 pre-existing skipped**, 76 passing test files. Automatic build/typecheck latest signal: **build OK**. No manual production build or deployment.
- New isolated direct-handler tests reject missing caller, spoofed owner ID, personal/reputation/name injection, foreign media URL, unavailable/foreign featured ID, denied writes and mismatched readback. Caller-only save preserves another seller and personal-field sentinels. These are mocked handler tests, **not hosted RLS proof**.
- Actual signed-out generated RPC against the local app returns **HTTP 401** before authenticated database work. No customer writes performed.
- Browser `verify_studios.py`: 1280/390/360; crop/zoom/drag, both independent studio states, navigation/typography changes, cancel/reset/defaults, store branding save/readback, reload and a fresh browser-context readback; no page errors/overflow. All authenticated reads/writes are intercepted fixtures: second-context evidence is **not a real second-device/database test**.
- `verify_owner_customization.py`: 1280/390/360; personal save/media gates unchanged, saved layout/focal fixture reload passed.
- `verify_store_guardrails.py`: 1280/390/360; guest editor absent, Marketplace purchase-mode discovery retained, separate PB Store/Bazaar pages and Bazaar cart visible, no overflow/page errors.
- Screenshots inspected: `/tmp/browser/design-studios/{1280,390,360}-store-studio-preview.png`; `/tmp/browser/store-guardrails/{1280,390,360}-{store-guest,pb-store,bazaar}.png`. Photos are labeled disposable design-test fixtures, never customer inventory. The studio screenshots include phone preview and the sticky save/reset/cancel footer; owner/guest storefront captures show the boutique composition. QR SVG/PNG downloads and print card remain tested by the studio suite.

## Still gated — not production-complete
1. Persisting arbitrary header geometry, typography/navigation order, backgrounds/overlay, rail arrangement, grid density and ratios requires separately approved appearance storage and matching public rendering. No migration/SQL was created or run here.
2. Existing branding paths enforce owner folders, but client image validation and URL ownership do **not** prove server byte scanning, moderation/quarantine, atomic two-image commit or orphan cleanup. These remain separately reviewed media prerequisites; no bucket/public access/policy change was made.
3. Featured eligibility is rechecked server-side before writing, not atomically with concurrent listing changes. Public product projection still filters inaccessible/expired items. Full catalog pagination and database-atomic eligibility remain prerequisites.
4. Store description currently uses legacy `profiles.bio`; personal social biography uses the separate social identity. This preserves current separation but does not establish a newly separated account/store schema. No private account identity is accepted by the new handler.
5. “Preview as Buyer” hides all owner controls and uses the store's existing public listing projection; it is still the owner's session, not evidence of a different buyer's block/follow permissions. Guest storefront UI is independently checked; full authenticated cross-account HTTP/storage denial and real device readback require an isolated auth/storage environment. No simulated visitor social access was released.
6. Personal media/custom appearance/public visitor release remain blocked as documented in `owner-customization-reconciliation.md`.

No production/shared database, customer data, storage policies, SQL, dispute V7/0068, accounting 0066/0067, payments, fees, payouts, supplier ordering, publishing or deployment changes were made.