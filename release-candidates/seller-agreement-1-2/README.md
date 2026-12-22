# Seller Agreement 1.2: ask existing sellers once — ACCOUNT STEP RUN

Version 1.2 states the selling fee by the seven seller tiers. The website prompt alone does not stop a sale, so the
same account step used for 1.1 (migration 0263) was run with the Owner-approved publication step.

- Run Dec 22 2026 after the Owner chose **Publish and notify**: all three sellers with an earlier acceptance (two on
  1.1, one on 1.0) now require review, and each has exactly one 1.2 notice pointing to Sales & Wallet.
- Verified after running: earlier acceptance versions/timestamps remain, the three purchase/bid/offer guards are
  enabled, 16 open Marketplace listings belong to the paused sellers, and the order count remains 11.
- Publication was requested; the first live-site fetch still served the earlier version, so deployment confirmation
  remains separate from this completed account step.
- Undo for one seller: they accept. Undo for all: set `seller_agreement_review_required = false` for those accounts.
