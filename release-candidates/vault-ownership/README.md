# Vault ownership after a paid purchase

`schema.sql` is the candidate; `run.sh` rehearses it on a throwaway local Postgres built from the structure-only
snapshot plus the master-platform parts (27 checks, see `rehearsal-output.txt`). It adds one table, three
functions and three triggers and replaces nothing live.

- Paid order -> one private Vault item per unit for the buyer (Marketplace, accepted offers, Vault offers,
  PB Hub, live shows). Repeated payment notices add nothing.
- On its way -> restricted: stays private, cannot be listed, offered or traded by a browser.
- Delivered -> restriction lifted, item follows the member's Vault setting.
- Refunded or cancelled before delivery -> withdrawn (status `reversed`), record kept. After delivery the item
  stays until a return is verified by staff; that decision is not automated here.
- Never copied: grading certificate, the seller's values.
- The step swallows its own failure, so it can never refuse a payment or an order change.

Switch off with `recovery.sql` (keeps every record), back on with `recovery-undo.sql`.
Not rehearsed here: the other live triggers on vault_cards and listings (the snapshot carries triggers for
orders only) and a real payment notice; both need one sandbox purchase after publishing.
