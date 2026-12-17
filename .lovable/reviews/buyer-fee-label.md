# Fee name setting — the exact database change

**Adds, and changes nothing that exists today:**

1. One settings line holding the name shown for the buyer's processing line. It starts as **"Card processing"**.
2. A permanent history of every change to that name.

**Rules built in**

- Only the Owner can change the name. Administrators cannot see or change the setting.
- The name can be only "Card processing" or "Buyer Platform Fee".
- "Buyer Platform Fee" cannot be switched on without your written record of who confirmed it (Stripe and legal counsel).
- You can switch back to "Card processing" at any time.
- It changes the **name only**. No fee, rate or payment rule changes, no extra buyer fee, no payment counters.

**Tested on a throwaway database:** all checks passed, including that undoing it keeps every record.

**After you approve:** I connect checkout, receipts, the pricing pages, Seller Hub and Owner Finance to this one name and add the control to your Finance screen. Until then every screen keeps saying "Card processing".
