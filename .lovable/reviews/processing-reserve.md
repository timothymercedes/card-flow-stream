# Processing Reserve — the database change to approve

**What it is.** A separate, Owner-only account book for card processing. Applied to the live database on Dec 17 2026 (migration 0258) with the Owner's approval. Nothing records into it until payments are connected, which needs separate approval.

**What it adds**
- One permanent record book with five kinds of lines: collected from buyers, Stripe's processing expense, refunds, your funding from company revenue, and your adjustments.
- Real and test money are kept apart.
- No line can ever be edited or deleted, by anyone. A mistake is corrected with a new adjustment line and a written reason.
- One line per payment: a combined Smart Checkout payment counts once, and a retry adds nothing.
- Only you can see the balances, add funding or make an adjustment. Admins, sellers and visitors see nothing.

**What you will see once the screen is built on it**
Total collected, pending, available, processing expenses, refunds, adjustments, your funding, surplus and shortfall.

**What it does not change**
- No fee, rate or who pays processing.
- No order, payment, seller balance, sales tax record, Founder commission or company revenue line.
- No money moves. Stripe cannot deduct fees from a separate balance, so this is a ledger checked against Stripe's real deductions.

**Tested (14 checks, all passed)**
One line per combined payment; six simultaneous notices for one payment made exactly one line; wrong signs refused; the payment step cannot add funding; shortfall and surplus add up; Admin refused; history cannot be edited, deleted or emptied; the other accounts were unchanged; switching it off keeps every record.

**After approval, as separate steps**
1. The Owner Finance screen.
2. Connecting payments so lines are recorded (collected amounts and Stripe's real deductions). This needs your go-ahead again because it touches the payment steps.
