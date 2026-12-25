# Seller return addresses — APPLIED LIVE (Dec 25 2026, migration 0290, Owner-approved, body identical to schema.sql)

Two new tables, nothing existing changed.
- `seller_return_addresses`: a seller's saved FROM / return addresses with one default. Browsers read their own only;
  writes go through the server after carrier validation.
- `shipment_address_records`: the FROM and TO address exactly as used for each generated label (orders and PB Trade
  sides). Insert-only: updates and deletes are refused for every caller.

Rehearsal: `run.sh` (18 checks) on the structure-only snapshot. Switch off only with `recovery.sql`, which removes
browser read access and keeps every address and record; the app then falls back to the profile address.
