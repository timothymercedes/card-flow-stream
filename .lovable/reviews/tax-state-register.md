# State tax register — the exact database change

**Adds, and changes nothing that exists today:**

1. A register with one line for each of the 50 states, Washington D.C. and five U.S. territories (56 lines). Each line holds its status, the reason, registration date, sales thresholds, filing frequency, next filing date and amount remitted.
2. A permanent history of every change you make to the register. It cannot be edited or deleted.
3. A record of every sale allowed without tax (with its reason) and every payment blocked for tax reasons.

**The payment rule it enables**

| Status you record | What checkout does |
|---|---|
| Registered | Collects the tax Stripe calculates |
| Registration required, not complete | Blocks the payment |
| No current obligation | Sells without tax and records the reason |
| No sales tax | Sells without tax |
| Unknown (the starting status for all 56) | Blocks the payment |

A failed calculation, or Stripe and the register disagreeing, also blocks the payment.

**Who can use it:** only the Owner can read or change the register. Administrators see nothing. Nobody can write to it directly.

**Tested on a throwaway database:** all checks passed, including that existing orders are untouched and that undoing it keeps every record.

**What it does not do yet:** it does not change checkout by itself. After you approve, I connect checkout, the Tax Center screens, the alerts and the Stripe registration sync. I have not entered any state's status or threshold; those come from you and your accountant.
