# PB Bazaar Vault ownership — review candidate

Adds the missing PB Bazaar source to the already-applied Vault ownership system (0178). No payment, inventory,
commission, shipping, tax, refund or payout function is replaced.

- A paid order creates exactly one private Vault item per unit on every order line, including variant and price.
- Pending, unpaid, failed, expired and canceled-before-payment orders create nothing.
- Payment notices and repair attempts are idempotent.
- Recorded delivery lifts the incoming restriction. Cancellation before delivery withdraws the item; cancellation
  after delivery does not pretend to prove a return or change possession.
- The trigger catches its own faults, so Vault trouble cannot roll back a payment. A service-only repair retries
  the complete acquisition after the fault is corrected.
- Existing incoming-item guards prevent premature showcasing, listing, offers and trades.
- Recovery disables the trigger and repair entry point without deleting or rewriting any record.

`bash release-candidates/vault-ownership-bazaar/run.sh` uses a throwaway local PostgreSQL built from the
structure-only snapshot. It applies 0178 and this candidate, exercises the real `bazaar_settle_order` payment
step, multi-line quantities, retries, delivery, cancellation, permissions, fault recovery and switch-off.
