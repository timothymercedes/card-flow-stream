# Launch promotion: eligibility and paid settlement (items 2-8)

Applied in the draft only as migrations 0201 (rules), 0202 (accepted Vault offers qualify, Owner answer Dec 12 2026)
and 0203 (reason-list fix found in rehearsal). They reach the app only when the draft is accepted. The offer stays off
(INTRO_PROMO_RELEASED and real seller sales are both closed). Rate 3%, 14 days (336 hours) and $3,000 are unchanged and
now fixed on every record.

Rehearsal: `python3 scripts/e2e-draft/promo_settlement.py` (66 checks, draft data only).
Undo: `rollback.sql` (not rehearsed; keeps all records). `vault-offers.sql` is the source of 0202.

Not proven here: a real Vault offer order (rule read only), real Stripe payments and refunds, and whether a commission
corrected at payment (paid after day 14, or promotion revoked during checkout) also changes the amount Stripe already
split for a legacy destination charge. Check that in the team test copy before the offer is switched on.
