# Consolidated owner studios — November 29, 2026

## Scope and safety

Code and isolated tests only. No SQL was executed; no shared/production database or storage writes, migrations, bucket/RLS/grant changes, payments/Stripe/orders/payouts/Live changes, publishing or deployment occurred. Dispute V7/0068 and Marketplace accounting 0066/0067 were not modified.

Preview: https://id-preview--c81c8301-d89c-4830-8ab7-06f678968bc1.lovable.app

## Truly implemented with existing persistence

### Personal profile (`/@username`)

- Owner-only Customize Profile studio with desktop and 390px live previews, Cancel, Reset to saved, Defaults and Save.
- Public social display name, username, bio and audience use the existing owner-scoped social identity handler and readback. They are independent from private account fields, mailing addresses, store bio and store branding.
- Classic, Centered and Compact layouts save through the authenticated caller-derived `savePersonalLook` handler and visibly rearrange the real owner header. A separate post-write read verifies the values.
- Single-cover vertical focal position saves to the existing `profile_cover_position` column, renders on the real page and is included in readback.
- Existing avatar/cover imagery renders in the preview. Visitor social and media reads remain fail-closed; guests and non-owners receive no edit controls.

### Seller store (`/seller/{username}`)

- Independent owner-only Store Design Studio with store logo and banner upload/replace/remove, crop, zoom, pointer focal positioning, keyboard arrows and accessible sliders. Cropped JPEGs are written only to the existing `listing-images/{verified-owner}/store-logo-…` or `banner-…` paths. No bucket or policy configuration changed.
- Shop name editing is integrated into the studio. Changed names go only through the existing `change_shop_name` RPC, preserving its 3–30 character allowlist, one-change limit and pending-order rules. The server never accepts a seller/owner target ID and never directly updates `shop_name` or `shop_name_changes`. Readback verifies a changed name.
- Store bio, validated social links, accessible fixed accent palette and up to six ordered actual eligible public Marketplace listings save through `saveStoreBranding`. The server rechecks caller ownership and active/public/Marketplace/non-demo/open/unexpired eligibility, then performs readback.
- The accent palette is explicit rather than arbitrary; every option has a measured light-or-dark text contrast pairing of at least 4.5:1.
- Desktop/phone studio preview and the store page's real Preview as Buyer mode work. Buyer preview hides owner controls and preserves the six store tabs, real listing search/filter/sort/price and Marketplace Buy Now/Make Offer/Auction modes.
- Personal social identity, personal layout/focal and other sellers' rows are outside the store write allowlist and covered by sentinel tests.

### Canonical link and QR

- Exact canonical payload: `https://pullbidlive.com/seller/{username}`. `/store/{username}` remains a 301 incoming alias. Personal sharing remains `/@username`.
- Approved owner views expose the exact link, Copy Store Link, system Share Store with copy fallback, QR sheet/card, local PNG/SVG generation, high-resolution 1200×1200 PNG download and a print-friendly store card.
- QR generation uses the installed local `qrcode` package only. No remote QR service is called. Branding edits do not change the payload.
- Fresh guest navigation to the canonical URL opens the public store, not settings, Seller Hub or the personal profile. Unapproved stores show unavailable with no listings or share controls.

## Explicitly disabled / setup needed

These controls are now visibly disabled rather than presented as saveable previews:

- Personal avatar/cover upload, replacement, removal, independent crop/zoom and collage add/remove/reorder/crop persistence. The existing private-media validation, moderation and atomic lifecycle gate remains unchanged. The global single-cover vertical focal slider is the sole supported crop-related persistence.
- Personal public location, avatar shape/size/placement/overlap, cover mode/height/overlay/tone and extra composition settings.
- Store header layout, logo placement/size, background treatment, banner height, spacing, overlay, typography, grid density, card ratio, featured arrangement/visibility and section ordering.

No localStorage, biography JSON or unrelated field is used to imitate cross-device persistence. The additive review artifact is `release-candidates/owner-appearance/UNAPPLIED_owner_appearance.sql`; it is outside migration directories and application imports and was not run. It proposes only bounded personal location/appearance, store appearance and pending media-review fields, with server validation, safe projections and isolated authorization tests listed as prerequisites.

## Verification evidence

- Full suite: **605 passed, 9 pre-existing skipped**, 77 passing files and one skipped file.
- Typecheck: `oj typecheck -b --noEmit` passed. Latest observability entry: **build OK**.
- `verify_studios.py`: **1280/390/360** passed with zero page errors or horizontal overflow. Covered integrated identity preview/cancel/save/reload, saved layout/focal readback, disabled unsupported controls, store logo/banner crop and drag, owner-scoped intercepted uploads, shop-name/bio/accent/social/featured save and reload, Cancel/Reset/Defaults, Preview as Buyer and fresh-context fixture readback.
- `verify_store_guardrails.py`: real signed-out server calls for store branding, personal appearance, identity and media preparation each returned **HTTP 401**. Guest store pages exposed no owner editor; PB Store and PB Bazaar remained separate; Marketplace modes remained present. All widths passed without overflow/errors.
- `verify_store_sharing.py`: canonical link, `/store` and former-name aliases, unavailable-store denial, Hub/Settings/owner link actions, copy/native-share invocation, QR file sharing/download and fresh guest destinations passed at all widths. Phone native methods were mocked to verify invocation only, not physical-device behavior.
- Actual downloaded PNGs at all three widths decoded to exactly `https://pullbidlive.com/seller/layout.review`; each was **1200×1200**. The print popup contained the same canonical URL. A physical printer and physical phone share sheet were not tested.
- Isolated handler tests cover absent caller, cross-account target injection with a shop name, personal/reputation/rename-counter injection, foreign media URLs, ineligible listings, write denial, rename denial, rename/readback mismatch and caller-only saves preserving personal/other-account sentinels.

Browser data and storage writes were intercepted disposable fixtures and are evidence of UI behavior only, not hosted authorization. Handler tests use isolated mocks and do not certify hosted RLS. Real guest HTTP 401 is transport-level evidence. Hosted two-account direct-write/storage denial, real customer-database persistence, second physical device readback and durable rename-alias ownership remain unverified because this task forbids shared writes and supplies no isolated auth/storage backend.
