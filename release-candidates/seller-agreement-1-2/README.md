# Seller Agreement 1.2: ask existing sellers once — PREPARED, NOT RUN

Version 1.2 states the selling fee by the seven seller tiers. The website prompt alone does not stop a sale, so the
same account step used for 1.1 (migration 0263) is needed: `apply-at-publish.sql`.

- Run it together with publishing version 1.2, never before (the live site would record 1.1 again).
- Sellers affected on Dec 22 2026: three with an earlier acceptance (two on 1.1, one on 1.0 already asked).
- Undo for one seller: they accept. Undo for all: set `seller_agreement_review_required = false` for those accounts.
