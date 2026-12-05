# Account self-approval guard

Status: APPLIED Dec 5 2026 as migration 0131 (owner-approved).

Problem: a member could change protected fields on their own profiles row (seller approval, verification, payout account, balance, holds, strikes, badges).
Cause: the guard trigger was SECURITY DEFINER, so current_user was always the owner and the trusted-caller branch passed everyone.
Fix: the trigger runs as the caller; only direct writes by anon/authenticated are restricted. Service role, owner-run database actions and admin/owner edits pass.

Evidence: bash release-candidates/profile-self-approval/run.sh (18 checks; gap shown before, returns after rollback, closed after re-apply); 22 live checks with a temporary member.
Rollback: rollback.sql restores the previous function exactly (this re-opens the gap).
Still self-declared: phone_verified (no text-message service connected).
