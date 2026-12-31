# Seller Agreement Amendment — Withdrawal Fees — DRAFT v0.3 (NOT APPROVED, NOT PUBLISHED, NOT IN EFFECT)

Status: draft prepared Dec 31 2026 for the Owner and legal review. No seller has been notified. Withdrawals are free today.
Policy version this draft would disclose: `wf-draft-3` (Owner revised the proposed schedule on Dec 31 2026, 18:41 UTC; `wf-draft-2` and `wf-draft-1` are superseded). Square brackets mark what the Owner or a lawyer must decide.

## 1. What changes
1.1 From the Effective Date, PullBid Live charges a withdrawal fee each time a seller withdraws earnings to their bank or card:
- Standard withdrawal strictly below $20.00: a flat $1.00.
- Standard withdrawal from $20.00 through $99.99: 2% of the amount withdrawn.
- Standard withdrawal of $100.00 or more: 1% of the amount withdrawn.
- Instant withdrawal (optional, only where offered and the seller's payout account is eligible): 2% of the amount withdrawn, at any eligible amount.

1.2 The fee is calculated on the gross amount the seller asks to withdraw, in integer cents. Percentage fees round to the nearest cent (half a cent rounds up). The tier is decided by that amount alone: $19.99 is below $20.00, $20.00 is not; $99.99 is below $100.00, $100.00 is not. The amount deposited is the amount withdrawn less the fee. Examples (standard): $19.99 costs $1.00 and deposits $18.99; $20.00 costs $0.40 and deposits $19.60; $99.99 costs $2.00 and deposits $97.99; $100.00 costs $1.00 and deposits $99.00.

1.3 There is no monthly subscription and no new PullBid minimum withdrawal amount in this draft. The $1.00 charge below $20.00 is the stated flat fee, not an additional percentage or an additional fixed fee. [Confirm after Stripe's written cost answers.]

1.4 Before every withdrawal the seller is shown the gross amount, the tier and rate (including "$1.00 flat" where applicable), the fee, the net amount to be deposited, the payout destination (bank name or card brand and last four digits) and the method, and must confirm. The confirmation also explains the $20.00 and $100.00 steps. Nothing is sent without that confirmation. The rate, fee and deposit amount the seller confirmed are recorded with the withdrawal.

1.5 The rate is fixed when the seller confirms. If part of a withdrawal is later returned by the bank, the matching share of the fee actually charged is returned; the withdrawal is not re-priced at another tier. A failed, cancelled, unsent or fully returned payout keeps no fee.

1.6 A gross request of $1.00 or less, or a net amount below Stripe's supported minimum, must be flagged for an explicit Owner exception/minimum policy before any fee activation. The implementation must not collect the seller's entire balance, create a zero or negative payout, or silently treat the request as free. This draft does not activate a new restriction or choose a minimum.

## 2. When no fee is charged
2.1 No fee is kept for a withdrawal that fails, is cancelled, is not sent or is returned by the bank. If only part of a withdrawal is returned, the matching part of the fee is returned.
2.2 A withdrawal requested before the Effective Date is not charged a fee, even if it is paid afterwards.
2.3 Existing free withdrawals remain unchanged until the Owner approves the agreement, legally binding consent, notice, provider verification and final activation.

## 3. What does not change
3.1 When earnings become available (confirmed delivery plus four hours), holds, disputes, risk reviews and every other payout rule are unchanged. A fee never makes held or disputed money available.
3.2 Commission, card processing, shipping and sales tax are unchanged.

## 4. How the fee is taken
[To be completed only after Stripe confirms a supported method. Stripe's Account Debits require the seller's legally binding consent, which this section must then contain. The standard fee must not be charged on the original sale or collected twice. Instant fees must come only from Stripe's own platform-pricing record.]

## 5. Effective Date, notice and acceptance
5.1 Effective Date: [date, at least ___ days after notice]. The fee is never applied to earlier withdrawals.
5.2 Notice plan (proposed): one in-app notice and one email to every seller at least [30] days before the Effective Date, with the full text and the examples above; a reminder [7] days before; the fee shown in Seller Hub from the notice date as "starts on [date]".
5.3 Acceptance: once per agreement version, recorded with version, date, time and seller, as for earlier agreement updates. Waiting for acceptance never blocks existing orders, legitimate withdrawals or support. [Decide: what a seller who has not accepted may do after the Effective Date.]

## 6. Open points for the Owner or a lawyer
0. The $20.00 and $100.00 steps: confirm that the disclosures in 1.4 are sufficient, including $19.99 costing $1.00 versus $20.00 costing $0.40, and $99.99 costing $2.00 versus $100.00 costing $1.00.
1. The explicit Owner exception/minimum policy for gross requests of $1.00 or less and net amounts below Stripe's supported minimum; no such policy is active in this draft.
2. Stripe's confirmed costs and whether the fee covers them (see the activation list), including small-payout gaps.
3. The collection method and the consent wording it needs (section 4).
4. Notice length and whether state law requires more for fee changes.
5. Whether instant withdrawals are offered at all, and Stripe's daily limit for them.
6. Whether staff sellers and Legendary Founders are treated the same (the build treats every eligible seller the same).
7. Refund of the fee where PullBid Live, not the bank, caused a failed withdrawal after it was paid.
