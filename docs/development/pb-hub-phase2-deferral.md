# PB Hub Phase 2 deferral

Owner decision: December 15, 2026. Team Testing only; production unchanged, Stripe sandbox.

## Scope
PB Hub stays in navigation at /shop as a black-and-gold Coming Soon page. Hub merchandise is removed from Home, recommendations, Marketplace shelves and shopping activity. Products, orders, schema and development are preserved. Owner management is at /admin/owner/pb-hub with verified Owner and personal staff-code checks.

New Hub orders and unpaid-to-paid transitions are refused by the database while closed, including privileged callers. Checkout checks existing order division before any Stripe call. Public listing policies hide Hub merchandise; private Owner inspection remains allowed. Existing completed records are not rewritten.

Activation defaults off. It requires trusted Phase 2 configuration readiness and real positive-priced available inventory. The Owner cannot self-set the trusted configuration flag through the activation action. Phase 2 financial and fulfillment configuration must be separately implemented/verified before that flag is enabled; no separate Stripe integration was created now.

## Deferred, not completed
- Purchased inventory and stock acceptance.
- Separate Stripe integration and financial configuration.
- Fulfillment operation and shipping-cost accounting.
- Owner-approved Phase 2 opening.

## Original trackers retained
Technical: **67/79 (84.8%)**; 5 partial, 4 blocked, 2 untested, 1 failed.
Original systems: **9/18 (50.0%)**; 8 partial, 1 blocked.

The original technical PB Hub row p3-hub already passed its recorded sandbox checks; original 18-system PB Store category was already draft-complete. Deferring Hub therefore removes no currently counted failed/blocked technical row and creates no new pass. Its unverified inventory, separate finance and retail shipping-cost acceptance are deferred separately.

Shared security, taxes, surcharge legality, payout control, main-preview safety, production withdrawal correction, OAuth/email, native apps, live media and PB Bazaar fulfillment remain applicable to their respective Phase 1 divisions. PB Bazaar is not PB Hub and is not deferred by this decision.

Earlier recommendations that proposed completing production withdrawal/payout or main-preview requirements solely by testing or relabelling were incorrect; those original blockers remain. A Bazaar checkout-only simulation cannot certify real supplier fulfillment. No 93.7% promise is supported by this scope change.

Fresh scan e973678 reports one error and eight warnings and remains unresolved; this PB Hub request does not silently clear them. No repeat Local Pickup test is needed.

## Verification this change
- 27 targeted regression tests passed (launch prerequisites, checkout denial, other-division preservation, PB Hub product authority, accounting and unchanged 79-check tracker).
- Browser verified at 1280×1800 and 390×844: exact Coming Soon message, no Buy Now controls, no horizontal overflow, no Hub Home shelf. Guest has no activation control.
- Database readback: launch enabled=false and phase2_ready=false; order gate trigger is installed. No existing order was edited. Owner-positive code-unlocked management remains an Owner acceptance check.
- No publish was requested for this change; new application code is in preview. Database gates are already applied to isolated Team Testing, including its published site. Production remains untouched.
- Signed-in existing buyer browser verification: staff access refused before private management mounts. No account or role changed.
- Final preserved-order readback: PB-001020 and PB-MFTEST1 remain paid/delivered with payout_held=true.
