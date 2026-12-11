# Speed-only database lookups (review candidate — NOT applied to the live database)

From the performance investigation of Dec 11 2026 (docs/development/performance-investigation.md). The slowest
requests the live database recorded are all PB Bazaar: the public product list (4.2–5.9 s per read) and the
background supplier catalog check (over a million reads, about 6.2 hours of database time). `schema.sql` adds five
lookups for exactly those reads. Nothing else changes: no table, column, access rule or record, and every read
returns the same rows as before. Cost: a little extra storage and slightly slower writes on three Bazaar tables.
Undo with `rollback.sql`.

Not measured before applying: the improvement itself (the plan can only be compared on the live tables). After
applying, re-read the slowest requests and record the new averages in the investigation document.
