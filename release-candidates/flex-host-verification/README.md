# Flex Live host verification (security finding, Dec 28 2026)

**Status: APPLIED LIVE Dec 29 2026 as migration 0295 (Owner typed "apply flex rule"; body identical to apply.sql; rehearsal re-run and live hash re-checked first).** Undo only with rollback.sql, which restores the previous function and touches no record.

Problem: the Flex page asks for a verified account, but the database let any signed-in member create a Flex room directly.

- `apply.sql` replaces `live_streams_require_approved_seller`: starting, reopening or converting into a Flex needs `live_verified` or an approved verification. Sale-show rule, server jobs, recurring shows, and pausing/ending an open Flex are unchanged. No rows change.
- `rollback.sql` restores the exact live function (hash in `live-hash.txt`). No rows change.
- `bash run.sh` — throwaway local database; 12 checks plus rollback hash. Passed Dec 28 2026.

Live data at preparation: 3 members have hosted Flex, all verified; no open Flex rooms; so no current host is affected.

Already in code (no database change): `supabase/functions/create-stream-input` refuses to set up a broadcast for an account that is neither verified nor an approved seller (`eligibility.ts`, Deno tests).
