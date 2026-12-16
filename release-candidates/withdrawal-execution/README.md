# Seller withdrawal execution (sending withdrawals to a seller's bank)

Status: applied in the Critical Launch Readiness draft only (migrations 0202 + 0203; schema.sql is both together,
parts/02-hold-note.sql is the second). NOT applied to the app. Sender setting and schedule: OFF.
Owner approval to develop and test: Dec 12 2026. Applying to the app and releasing the sender are separate decisions.
Requires: withdrawal-concurrency (0201).

## What the audit found (read only, Dec 12 2026)
- Seller accounts are Express accounts created by the app; the platform is liable for losses.
- Sales are destination charges: the seller's share is placed in the seller's own provider balance when the buyer is charged.
  A withdrawal is therefore a BANK PAYOUT from that balance. A platform transfer would pay the seller twice and is never made.
- Seller accounts are on the provider's automatic DAILY payout schedule (2-day delay). The provider pays the whole
  balance to the bank by itself; delivery, the 4-hour wait, release percentages and holds do not apply to real money today.
  One automatic payout of $1.80 was made this way on May 29 2026.
- Nothing in the app sent, completed or failed a withdrawal; requests were only recorded.

## What this adds
- payout_executions: one permanent sending record per withdrawal (seller, amount, account, bank destination, retry key),
  written before the provider is asked. payout_execution_events: permanent history and alerts.
- withdrawal_begin (claim + recheck holds, frozen earnings, unscanned labels, balance), withdrawal_uncertain,
  withdrawal_refused, withdrawal_apply_provider_state (the only step that applies a provider status; completes only on
  'paid', reverses on a bank return), withdrawal_due, withdrawal_reconciliation_report, withdrawal_note_hold. Server only.
- App: src/lib/withdrawalExecution.ts (rules), withdrawalSender.server.ts (sender, notices, reconciliation),
  /api/public/hooks/withdrawal-sender (not scheduled), payout notices on both notice addresses, seller status labels.
- States: requested -> sending -> submitted -> paid; failed; returned; needs_review. "Completed" only after the provider
  confirms the bank payout as paid.

## Evidence
- scripted-provider-output.txt: 67 checks, real sender + real database steps, scripted provider faults.
- provider-test-output.txt: 15 checks with genuine TEST bank payouts on the Owner's test account (notice delivery simulated).
- withdrawal-concurrency/race.py: 53 checks re-run after this package.
- Unit tests: src/lib/withdrawalExecution.test.ts; the scheduled address is in src/test/cronEndpointsAuth.test.ts.

## Review before applying to the app
Migration: additive only (two tables, functions, one column comment). No existing function, policy, column or row is
changed; no policy value is touched. Safe to apply while the sender is off: nothing calls the new steps.
Order: 0201 withdrawal-concurrency first, then this.
Before releasing the sender (each needs the Owner):
1. Decide the stuck $9.50 withdrawal (see docs/development/withdrawal-execution-and-test-setup.md).
2. Switch every seller account to payouts on request (manual schedule) on the real payment account, and make new seller
   accounts start that way. Until then the sender refuses to send (payout_schedule_not_manual).
3. Add payout.paid, payout.failed, payout.canceled and payout.updated (connected accounts) to the real notice address.
4. Store LIVE_WITHDRAWAL_SENDER_RELEASED = true and schedule /api/public/hooks/withdrawal-sender.
5. First real withdrawals under observation; watch the alerts and the daily reconciliation.
Not yet built: an Owner screen for alerts and review items (they are in payout_execution_events and
financial_integrity_alerts); resolving a needs_review item is a manual, Owner-approved step.
Not tested: provider-delivered notices, a request made on screen, Express test sellers, real money.

## Switching off
- Stop sending at once: remove LIVE_WITHDRAWAL_SENDER_RELEASED (or the schedule). Payouts already accepted still settle.
- recovery.sql: refuses new claims in the database, keeps every record, keeps confirmation of payouts already sent.
  recovery-undo.sql reverses it.
- rollback.sql is rehearsal-only: it removes the tables and refuses to run when any sending record exists.
