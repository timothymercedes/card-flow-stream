# Local pickup codes (APPLIED LIVE Dec 10 2026 as migration 0191, owner-approved)

- `schema.sql`: one new service-only table (`order_pickup_handoffs`) and three service-only functions. Additive; changes no existing table, policy or function.
- `run.sh`: 36 checks on a throwaway local Postgres built from the payout and envelope rehearsal bases. Never connects to the shared database.
- `switch-off.sql`: recovery; removes the entry points and keeps every record.
- Payout rule in `confirm_pickup_handoff` (`_release`): four hours after the handover (owner's answer, Dec 10 2026).
- New sellers' pickups go through the existing first-deliveries screening, which holds orders without tracking for payout review.
- Still missing before any order can be a pickup: the listing option (pickup / pickup area) and a checkout choice that skips shipping and calls `register_pickup_order`. App screens stay empty until then.
- The owner's Local Pickup Center roadmap (Dec 10 2026) adds buyer Accept Item before the code activates, identity checks, appointments and code expiry; this candidate must be extended for those before it is applied.
