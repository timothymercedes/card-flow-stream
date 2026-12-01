# Separate finding — the earnings ledger accepts entries from anyone

Found while testing Stage 1. Not part of the Stage 1 migration.

## The gap

The database function that writes earnings and tax entries (`log_platform_revenue`) can be called by any visitor, signed in or not, and it does not check who is calling. Someone could add made-up entries to your earnings ledger. They could not take money out — only you can request a platform payout — but the ledger, the dashboard totals and the withdrawable figure could be made wrong.

Read-only check today: the ledger has 0 entries, so nothing has been added by anyone.

## The change

Permission only. Only the server keeps the right to record entries. No table, row or function body changes. All app code that records entries already runs on the server.

```sql
-- SEPARATE, NOT PART OF STAGE 1's MIGRATION. Needs its own approval.
-- Today any visitor can call log_platform_revenue() and add entries to the earnings ledger.
-- Only the server (service role) and trusted database functions need it.
REVOKE ALL ON FUNCTION public.log_platform_revenue(public.platform_revenue_kind, bigint, uuid, uuid, uuid, text, text, text, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.log_platform_revenue(public.platform_revenue_kind, bigint, uuid, uuid, uuid, text, text, text, text, jsonb) TO service_role;
```

## Rollback

```sql
GRANT EXECUTE ON FUNCTION public.log_platform_revenue(public.platform_revenue_kind, bigint, uuid, uuid, uuid, text, text, text, text, jsonb) TO PUBLIC, anon, authenticated, service_role;
```

## Test results (throwaway database)

```text
PASS: L0 TODAY a signed-out visitor can add a fake earnings entry
PASS: L1 after lockdown a signed-out visitor is refused
PASS: L2 after lockdown a signed-in member or admin is refused
PASS: L3 the server can still record entries, and a repeated event is not recorded twice
PASS: L4 ledger unchanged by these checks
```
