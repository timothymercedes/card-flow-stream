# Shipping provider switches (prepared, NOT applied)

Stores the Owner's on/off switch for each postage provider (EasyPost primary, Shippo backup) and a permanent
history of every change. Two small tables and one function; replaces no live function; touches no order, label,
tracking record or ledger line.

- `schema.sql` — the change. Browsers cannot read or write either table; the server reads them; only
  `set_shipping_provider_enabled` changes them, and it accepts the Owner alone, with a reason.
- `run.sh` — rehearsal on a throwaway local Postgres built from the structure-only copy of the live database
  (28 checks, `rehearsal-output.txt`). The shared database is never contacted.
- `recovery.sql` / `recovery-undo.sql` — production switch-off: freezes the switches at their current values and
  keeps every record. `rollback.sql` is rehearsal-only and refuses to run once a change is recorded.

Until this is applied with the Owner's approval, the app treats both providers as on and the Owner panel says the
switches are not stored yet.
