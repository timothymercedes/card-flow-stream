# Repaying a buyer when Stripe will not refund the original card — staff procedure

Status (Dec 5 2026): PREPARED, NOT in use. The records this procedure writes to
(`release-candidates/refund-reversal-first/stage2d_manual_repayment.sql`) are not applied. The staff screen
exists in held work at `/admin/refund-repayments` (owner and administrators only, not linked from any menu)
and stays closed until BOTH the records are applied and the server setting
`MANUAL_REFUND_REPAYMENT_RELEASED` is exactly `true`. While closed it reads no case and records nothing; it
offers a made-up example for review. No real payment uses the affected payment model. Nothing here moves
money by itself.

## When this applies
Only when ALL of these are true:
1. The refund case shows **"refund failed"** and **"must be refunded another way"**.
2. Staff received the alert "manual refund required" for that order.
3. Stripe shows no refund for the order that is succeeded or still in progress.

Why it happens: Stripe accepted the refund, then the buyer's bank rejected it (closed, expired or cancelled
card). The money came back to PullBid Live. Stripe then refuses every further refund to that card
(confirmed in Test Mode on Dec 4 2026), so the card can never be used to repay this buyer.

Where the money is: with PullBid Live. The seller's share was already taken back, once, and stays with
PullBid Live. The seller is not charged again and is not paid back.

## Never do these
- Never press "refund" or "re-send" again for a case marked "must be refunded another way" once you have
  started repaying another way. (The system refuses it after the repayment is recorded.)
- Never repay from a seller's balance, a reserve, or disputed funds.
- Never repay more or less than the amount shown as "still owed".
- Never write a card number or bank account number in the reference or note.
- Never mark the order "refunded" by hand. The repayment record is the proof.

## Steps
1. **Re-check first.** Run the case's re-check. If it now shows "refunded" or "in progress", stop: the
   buyer is being paid by card.
2. **Contact the buyer** through the order's message thread (not a new email address they give you in
   chat). Tell them the card refund was rejected by their bank and ask how they want the money.
3. **Verify the buyer** before sending anything: the request must come from the signed-in buyer account of
   that order. For a bank transfer, the account holder name must match the buyer's name on the order.
4. **Send exactly the amount still owed**, by a way the owner has approved (see "Owner decisions").
5. **Record it** (first staff member): amount, way of paying, the bank's or app's confirmation number, the
   date the money left, an optional note. The system re-reads Stripe at this moment and refuses the entry
   if any card refund succeeded or is in progress, if the amount differs from what is owed, or if a
   repayment is already recorded for the case.
6. **Confirm it** (a second, different staff member): checks the confirmation number against the bank or
   app statement and confirms. One person cannot do both steps.
7. **Tell the buyer** it was sent, with the date and the last characters of the confirmation number.
8. **Acknowledge the two staff alerts** for the case.

## What the system guarantees (tested)
| Rule | Evidence |
|---|---|
| A failed refund is never shown as refunded | 18 recovery tests; 45 database checks |
| One repayment per case, exact amount, two different staff | 8 tests; 45 database checks incl. two entries at the same moment |
| After a repayment is recorded, no card refund can be sent or counted for the case | tests + database guard |
| A staff re-send and a repayment can never both happen: whichever is saved first blocks the other | tests + database row lock |
| Repayments are permanent: never deleted or rewritten | database checks |
| Staff alerts are raised once per event, however often the case is re-checked | 18 recovery tests |

## Owner decisions still needed (business, not built)
1. Which ways of paying are allowed (provisional list in the code: bank transfer, cheque, payment app,
   other) and which account the money is sent from.
2. Whether store credit may ever be offered instead (not in the list today).
3. Who may record and who may confirm (today: any two different admins or the owner).
4. What to do when the buyer cannot be reached (how long to hold the money, and any legal duty for
   unclaimed funds — a question for your accountant).
5. Whether the order is reopened and how the tax entry is corrected when a refund fails later
   (approval item 13 in `docs/production-approval-package.md`).
