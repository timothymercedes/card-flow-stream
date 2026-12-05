# Similar security gaps — database rules (APPLIED Dec 5 2026 as migration 0135)

Prepared Dec 5 2026 after migration 0134. Nothing here is imported by the app or placed in a migration folder.

- `apply.sql` — sale live shows need an approved seller (Flex, existing shows, recurring copies and server jobs unchanged); reward definitions and listing boost settings become owner-only to change.
- `rollback.sql` — restores the rules as read from the live database on Dec 5 2026.
- `run.sh` — throwaway local Postgres rehearsal: gaps shown, apply twice, checks, rollback (gaps return), re-apply.

Applied to the shared database with the owner's explicit approval on Dec 5 2026; live policies and trigger were read back afterwards. `apply.sql` must stay identical to migration 0135 (checked by src/lib/selectedSecurityFixes.test.ts).
