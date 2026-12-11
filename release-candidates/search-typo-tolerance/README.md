# Typo-tolerant Marketplace search (review candidate — NOT applied to the live database)

Rehearsed Dec 11 2026: `bash release-candidates/search-typo-tolerance/run.sh` — throwaway local Postgres, 25 checks.

- Replaces `search_marketplace` only. No table, column, index or record changes. Uses pg_trgm (already installed live).
- A search that finds something as typed answers exactly as today (15 ordinary searches compared item by item, order and total).
- Only when nothing matches are close spellings tried: every word of four letters or more must be close to a word in the
  title, set, category, department or shop name (strict word similarity >= 0.42, set from measured misspellings);
  shorter words must appear as typed. The answer then carries `close_matches: true` and the Marketplace says so.
- Department, price and other filters, sorting, paging and availability rules apply to close matches unchanged.
- At today's catalogue size the extra work is negligible; for a catalogue of many thousands of items a trigram index
  on titles should be added first (not included: an index is a schema change of its own).

Undo: `rollback.sql` puts the live function back exactly (hash-checked) and touches no record.
