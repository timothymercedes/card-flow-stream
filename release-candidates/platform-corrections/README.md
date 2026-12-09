# Platform corrections (Dec 9 2026)

Two database changes from the owner-authorized unified correction project. Both were rehearsed with `run.sh`
on throwaway Postgres built from the live structure snapshot (59 checks, all passed) and then applied live
with identical text: `offers.sql` as migration 0176 and `vault.sql` as migration 0177.

- `offers.sql`: a buyer can answer a seller's counteroffer with a new price (between their last offer and the
  seller's price). Nothing is held or charged by a counter. The response window stays the buyer's chosen length.
- `vault.sql`: Public Vault announcements exist and show only while the owner's Vault is open to the public;
  opening a Vault makes one announcement. Narrowing only.

Undo with `rollback.sql`: it restores the previous text of the four replaced steps and removes the added ones.
It deletes no record, so it is safe in production.
