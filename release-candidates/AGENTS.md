# Release candidate rules

- Recently Sold reads only through a reviewed definer projection returning approved public fields; public code never queries order tables, so buyer and payment details cannot leak.
- Database release candidates rehearse on the structure-only snapshot in release-candidates/security-order-addresses via their own run.sh; this keeps checks faithful to live columns without touching the shared database.
