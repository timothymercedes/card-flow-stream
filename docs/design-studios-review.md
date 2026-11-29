# Owner Design Studios and canonical Store QR — code-only review

Base reviewed: c44eb0a58ea4846085817adb003ab8aec0df4b50. No publishing/deployment. No SQL executed for this extension; no shared data, storage policies/buckets, grants, fees, Stripe, supplier or dispute files changed.

## Implemented
### Personal owner
- Authenticated owner-loaded Design Studio; guests/other profiles cannot open owner dialogs. Inputs clear on viewer changes; only private authenticated image downloads enter the personal editor.
- Upload, native canvas crop export, 1–4× zoom, pointer/touch focal drag, keyboard-adjustable horizontal/vertical ranges and per-image reset. Avatar removal/replacement and cover panels add/remove/reorder (max three) operate independently from store images.
- Avatar size/shape/position, image/plain/gradient/collage cover modes, overlay readability and classic/centered/compact header previews. Desktop/390px preview controls; no fabricated collector content or account contact/location reads.
- Save/cancel/reset-to-saved/defaults. Existing `profile_layout` and `profile_cover_position` persist through caller-scoped profile updates and explicit readback. Actual owner page reads saved layout/focal fields. Cropped bytes persist through existing private registered media upload/removal handlers; previous bindings are removed only after replacement uploads succeed; media bindings are reread. Cancel performs no writes.
- Additional avatar/background/overlay appearance values are **in-memory preview-only**, explicitly labeled; they are not persisted to undocumented fields or browser storage and do not activate visitor reads.

### Store owner
- Independent logo/banner crop, zoom, focal drag, upload/removal and local canvas export. Uses existing `avatars` for **store_logo_url**, and reviewed owner-folder `listing-images` for **banner_url**; never writes personal avatar or personal cover bindings.
- Header presets, overlay, grid density, square/portrait/landscape card ratio, featured rail/grid preview with actual eligible owner listing rows only. Existing bio/accent/social/featured editor retained alongside studio, with safe scheme/credential validation and platform handle normalization.
- Featured candidates now exclude hidden/draft/cancelled/expired/demo/closed/non-Marketplace rows; selected persisted IDs are intersected with available owner rows, capped at six. No new inventory is fabricated.
- Existing logo/banner/bio/accent/social/featured values save and read back, refreshing storefront. New header/grid/ratio/overlay preferences remain clearly marked **preview-only**, pending schema approval.

### Store QR
- Already-installed local `qrcode` library, no remote QR API or new package.
- QR payload is always `https://pullbidlive.com/seller/{username}`. Share/copy use the same canonical public store URL; personal `/@` links and `/store` aliases never enter QR payloads.
- Owner visible QR section, editor QR, bottom share sheet, system share with clipboard fallback, SVG download, real **1200×1200 PNG** download and print-friendly branded store-name/URL/QR card. User text escaped in print document. No new QR-only route or customer records.
- `/store/{username}` remains permanent 301 to `/seller/{username}`; existing incoming URLs and commerce actions preserved.

## Unapplied schema candidate
`release-candidates/personal-profile-layout-review/design-studio-appearance.sql` adds two independent JSON objects: personal_social_identities.appearance and profiles.store_appearance. It is outside migration registration/imports, was **not executed**, and introduces no visitor grants/policies/storage changes. Each object is bounded to 8 KB. Before approval, add dedicated validated owner read/save projections, exact allowed value schemas and explicit public-safe store projection. Do not infer audience security from these cosmetic settings. Roll back UI activation first; retain settings and user-created images, never restore permissive media access.

## Verification
- Browser tests at **1280 / 390 / 360** drive actual components with intercepted disposable auth/data/media only: image upload selection, avatar zoom, pointer focal drag, layout/shape/size/position changes, collage reorder/remove/add, overlay/background, desktop/phone previews, cancel-no-write, reset/defaults, existing-field saves/readback, independent personal/store writes, QR generation, actual downloads, mobile share sheet and print-card popup. No horizontal page overflow; final run **zero page errors**.
- Downloaded PNG files decoded independently through ZXing at all widths: exactly **https://pullbidlive.com/seller/layout.review**, dimensions **1200×1200**. Unit tests also decode local QR matrices for two different owners and confirm canonical/alias/social separation.
- Full unit suite **541 passed / 9 pre-existing skipped**, 71 passing files. Automatic typecheck/build latest log **build OK**. Crop math tests assert exact source rectangles and clamped focal movement; URL tests reject javascript/data schemes. No manual build command.
- Reproducible browser fixture scripts: `scripts/tests/design-studios/verify_studios.py`, `fixture_base.py`, `decode_downloads.cjs`. Output stays in `/tmp/browser/design-studios`. Run browser script from project root with Python; decode using `NODE_PATH=/dev-server/node_modules bun scripts/tests/design-studios/decode_downloads.cjs`.
- Browser fixtures are **not** real owner-session/backend/security release proof. All data writes and server-function calls are intercepted; no production fixture rows, accounts, email/payment or storage objects created. The earlier layout review's 60 PostgreSQL checks predate this extension; no SQL ran after the owner's no-SQL instruction.

## Remaining / not claimed
- Persistent avatar shape/size/position, background/overlay/panel metadata, store header/grid density/card ratio/section layout require approved additive schema and validated owner adapters. Current previews work; saved cosmetic fields are limited to existing approved model.
- Whole multi-image replacement transaction/cleanup and upload-review quarantine remain backend release prerequisites. A mid-save upload failure may leave an extra private registered replacement; existing owner content is retained until all replacement uploads finish. Canvas CORS failures report errors; there is no proxy/security bypass.
- Real-device native share/print UI and mobile video codecs not verified on physical devices; headless tests validate popup content/downloads, not printer output.
- Actual visitor sharing still fails closed. Full auth/storage role + object authorization and alias/Vault/consumer reconciliation remain the blockers in `docs/personal-profile-layout-review.md`; studios do not make public profiles production-ready.
- Global brand/navigation, Account & Security `/profile`, PB Store TCG positioning, PB Bazaar general merchandise, Marketplace Buy Now/Offer/Auctions unchanged.