# Staff Bazaar catalog list times out (candidate, NOT applied)

Seen Dec 5 2026: the catalog list on /admin/bazaar-suppliers ends with "canceling statement due to
statement timeout". The store now holds 6,826 products; every row is permission-checked by four
database functions, and "newest first" plus an exact total forces a check of every row.

Already fixed in the app (no database change): the seller Store dashboard list now loads 50 at a
time in id order, which lets the database stop early (6.7 s instead of a timeout).

Options for the staff catalog list, both needing the owner's approval:
1. `index.sql` — an index so "newest first" pages can stop early. Additive, removable with `rollback.sql`.
   It does not remove the cost of the exact total, so the page may also need an estimated total.
2. Read the list with the server credential after the existing admin check in
   `src/lib/bazaarCatalog.functions.ts`. No database change; it changes who the database sees as the
   reader for this one staff-only list, so it is a security-relevant code change.
