# PB Bazaar product-view popularity — approval candidate

APPLIED LIVE Dec 21 2026 with Owner approval as migration 0277 (byte-identical to schema.sql). Migrations 0278 and 0279 followed at once: the shared database grants new functions and tables to anon/authenticated by default, so REVOKE FROM PUBLIC alone left the ranking callable and the table granted (row security still refused it); both are now service-only as designed. Verified live: page view counted, service ranking read, browsers refused (42501). No publication, supplier order, payment or paid service.

## Owner choices covered
- Product views join orders/checkouts as popularity signals for the daily supplier recheck.
- Recent order/checkout units rank first; view count ranks second. With almost no orders yet, views therefore order the remaining products.
- The listed-product/new-product rotation is a separate application-only change: three listed-product turns for every new-product turn, with unused turns going to the other kind.

## Database change
- `bazaar_product_view_days`: one row per product and UTC day, containing only product id, date and count. No account, visitor, device, IP or session identifier.
- `record_bazaar_product_view`: anonymous/member entry point; records only published products in active stores and returns only true/false. Direct table reads/writes remain service-only with row security enabled.
- `bazaar_popular_product_ids`: service-only bounded aggregate over the last 30 days. It prevents browser row caps from changing the ranking and exposes no order activity publicly.

The application records a view after the product page mounts, without blocking rendering or checkout. If the function is absent it does nothing. The hosted scan falls back to order-only popularity only for the missing-function response; any real database fault remains an error.

## Verification
`bash run.sh` uses throwaway local PostgreSQL with no network listener and no shared credentials. It checks grants, row security, public/private behavior, concurrent-safe upsert shape, the 30-day window, ordering, eligibility, limits, absence of visitor identifiers, and non-destructive recovery. Final rehearsal Dec 21 2026: 26 checks passed, 0 failed.

## Apply only after separate explicit Owner approval
First compare live `bazaar_products`, `bazaar_stores`, `bazaar_order_items`, `bazaar_supplier_product_links` and `bazaar_store_is_active` with `setup.sql`; the Dec 21 read-only check confirmed the referenced live columns and active-store helper. Apply only `schema.sql` through the migration tool, regenerate database types, then verify one real product view and the service-only ranking without exposing counts.

`recovery.sql` switches off recording and removes the ranking entry point so the application returns to orders/checkouts. It deliberately retains every view row and never drops the table, existing products, orders or supplier links.
