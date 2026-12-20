# PB Bazaar search step (APPLIED LIVE Dec 20 2026, migration 0272, owner-approved)

Prepared Dec 20 2026. Rehearsed with `bash run.sh` on a throwaway local database built from the structure-only
copy of the live one: 24 of 24 checks pass. Nothing here has touched the shared database.

## Why
A Bazaar search for part of a product name reads every product. Three lookups ("indexes") fix that, but the
rehearsal showed the database will not use them for a visitor's own query: row rules must decide who may see a
product before the words may be looked at (check 8). So the lookups are reached through one new step,
`bazaar_search_product_ids`, which returns ids only and applies the product row rules for the caller itself.

## What changes
- `schema.sql`: three lookups on product name, brand and department, and the search step. No table, column, row
  rule or record changes. Safe to run twice.
- The site already asks for the step and falls back to today's search when it is absent (src/lib/bazaar.ts), so
  the order of "apply" and "publish" does not matter.
- `rollback.sql`: removes the step and the lookups. No record is touched and the site falls back by itself.

## What the rehearsal proves
- The four live steps that decide who sees a product are byte-identical to the live database (live-hashes.txt).
- Same products in the same order as today for a visitor, a signed-in member and the owner of a closed store,
  for eight searches (rare word, common word, brand, department, two words, two letters, no match, signs).
- Drafts and products of closed stores are never returned to a visitor.
- Department limit, second page, a 60-product ceiling per request, wildcard signs treated as text.
- Only visitors, members and the server may run the step.
- Undo leaves the table exactly as it was.

Local timing on 12,003 products, as a visitor (median of 5): rare word 90 ms -> 0.05 ms, common word 91 ms ->
7 ms, no match 91 ms -> 0.04 ms, brand 4 ms -> 3 ms. Live timings will differ; the live database recorded 4.2 s
and 5.9 s averages for these reads on Dec 11 2026.

## Not covered
- Timing on the live database (needs the Owner's approval to apply).
- The staff catalogue list on /admin/bazaar-suppliers (see ../bazaar-catalog-speed).

## Applied Dec 20 2026
Owner approval 19:11 UTC. Before applying: rehearsal rerun (24 of 24), the four visibility steps matched the live database, no search step or lookup of these names existed, nobody was writing to the table. After applying: product fingerprint identical (no record changed), three lookups valid, a visitor's search through the step returned the same 12 products in the same order as the old search, and the database's own timing for the word search fell from 42.2 ms (reads every product) to 2.1 ms (uses the lookups). Undo: rollback.sql.
