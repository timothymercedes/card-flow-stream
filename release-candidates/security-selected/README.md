# Selected security findings — database candidate (NOT applied)

Prepared Dec 5 2026. Nothing here is imported by the app or placed in a migration folder.

- `apply.sql` — sale listings need an approved seller (trade-only Vault listings and PB Store posts unchanged); wheel reward amounts and Bazaar pricing rules become owner-only to change, administrators keep read access.
- `rollback.sql` — restores the rules as read from the live database on Dec 5 2026.
- `run.sh` — throwaway local Postgres rehearsal: gaps shown, apply twice, 32 checks, rollback (gaps return), re-apply.

Needs the owner's explicit approval before it is applied to the shared database. After applying, the two admin screens
(wheel rewards, Bazaar pricing) must tell non-owner administrators that saving is owner-only, because a refused save changes zero rows without an error.
