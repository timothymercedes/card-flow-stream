# Stable public store sharing — code-only review

## Implemented
- Retained **`https://pullbidlive.com/seller/{username}`** as canonical. `/store/{username}` remains a permanent 301 incoming alias. Switching these would unnecessarily change existing canonical links; there is no redirect back to `/store`.
- QR, owner copy controls, studio share controls, generic storefront sharing and seller metadata now agree on the production-origin URL even when opened in the local/hosted preview. They never encode the editor, preview origin or personal `/@username` URL.
- Owner toolbar shows **Copy Store Link**, **Share Store**, and **Store QR & share**. Full editor includes the branded QR/link panel. Supported phones use native URL/file sharing; unsupported desktops copy the URL or download the PNG. Failed native URL sharing falls back to copying; cancellation is quiet; clipboard/file-share failures show actual errors.
- Local `qrcode` generation retained: black/white scan contrast, four-module quiet zone, store name and small PullBid treatment outside the QR. Real 1200×1200 PNG, scalable SVG and escaped one-page print card. No remote QR API, uploaded private data or tracking added.
- Explicit **Visit store** / **Visit personal profile** links appear together in the share panel; storefront cover links to the personal page separately.
- Former-username client resolution uses existing `resolve_former_username`, then verifies the current public profile before navigation. Stale reads, same-name loops, missing targets and unexpected identities do not trigger chained redirects.
- URLs derive solely from the username: banner/logo/accent or personal layout edits cannot change the payload.

## Tests and visual observations
- Full suite: **588 passed, 9 pre-existing skipped**. Latest automatic compilation/typecheck: **build OK**.
- Unit tests: exact canonical consistency, distinct usernames map to distinct URLs, phone native share, desktop/failure copy fallback, cancellation/error behavior, verified alias target and rejection of cyclic/dangling/misdirected aliases. Existing QR tests decode the actual matrix to the exact canonical public URL, never personal/alias paths.
- `verify_store_sharing.py`: 1280/390/360, incoming `/store/former.review` resolves to `/seller/layout.review` with matching canonical metadata; owner share/copy, native URL/file-share invocation, desktop image download and visible copy failure. Fixture alias/read data are intercepted. Phone native methods are mocked invocation evidence, not physical-device share-sheet confirmation.
- `verify_studios.py`: desktop/390/360 independent crop/save/readback, print card, PNG/SVG downloads still pass. `decode_downloads.cjs` decoded each exported **1200×1200** PNG to **`https://pullbidlive.com/seller/layout.review`**.
- Share-panel screenshots inspected at `/tmp/browser/store-sharing/{1280,390,360}-share-sheet.png`; visible QR, readable name/link, touch-sized actions, no horizontal overflow or page errors. Test photography remains explicitly disposable fixtures, not production inventory.

## Sitemap and remaining dependencies
- Reviewed `public/sitemap.xml`: it lists real static destinations only, no `/store/{username}` aliases or invented dynamic stores. No sitemap rewrite needed to remove wrong canonical store URLs. Dynamic seller discovery/updated alias indexing requires a separately reviewed safe public inventory source; no fictional username was added.
- Existing username uniqueness/history and alias RPC are reused, not changed. A verified current username maps to its public identity; durable **printed-QR survival after every rename is not certified** by code tests. Retained aliases must be bound to the original owner, never reassigned, and resolve to the current name. Audit retention/uniqueness, chained renames and alias takeover in an isolated auth/database environment before guaranteeing permanent printed links.
- `/store/{username}` alias is an actual HTTP 301. Former-name resolution inside the current seller page is verified client navigation, **not a server-side SEO 301**; server-side safe alias resolution needs its own reviewed read projection/runtime work. No schema, SQL or policy change executed.
- Full hosted account-to-account alias ownership and physical phone sharing remain unverified; no production test records or customer writes were made.

No production/shared database/storage changes, migrations, SQL, payment/checkout changes, publishing or deployment.