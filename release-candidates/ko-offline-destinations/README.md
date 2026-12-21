# Offline K.O. destinations — approval candidate

NOT APPLIED TO LOVABLE CLOUD. No publication or paid services.

`bash run.sh` creates a throwaway local PostgreSQL database with no network listener. Final rehearsal: 22 checks passed on Dec 21 2026. Its helper contracts model the live access rules; this is isolated evidence, not live or physical-device verification.

## What changes
- `ko_recipient_people`: signed-in, bounded caller-authorized identity projection for followed-creator suggestions. Keeps tester visibility, blocking and deactivation exclusions; no private profile fields or private-show discovery.
- `start_profile_ko`: source host only, live show required, maximum three unique recipients, canonical identity and current public show resolution. Recipients without a public live show use their ordinary profile page, whose existing privacy rules remain in force.
- Running or unsettled auctions are refused. No bids, orders, payments, fees, camera settings or settlement records change.
- One source-show lock serializes retries. A retry returns the recorded destinations and never posts duplicate notices. Destination reads take no row locks, avoiding opposite-direction host handoff lock cycles.
- Recipient notices reuse `notify_user`, respect delivery preferences and tolerate delivery failure. No guarantee that every recipient receives a notice.
- `recovery.sql` revokes both new entry points and retains every record. Existing all-member request and timed-note candidate remains separate and unapplied.

## Before applying, after explicit Owner approval
Compare the current live source-table columns and triggers, `public_profiles_by_ids`, `social_users_unblocked`, `account_is_deactivated`, `security_actor_active`, `security_review_stream_can_read`, and notification delivery/validation against these contracts. Rehearse any discrepancy with the actual live definitions before applying. Do not bypass a trigger or alter an existing financial guard.

Apply only `schema.sql` via the migration tool, then verify grants, blocked/deactivated recipient refusal, retry behavior and real host/recipient accounts. Real multi-device handoffs and notices remain unverified.
