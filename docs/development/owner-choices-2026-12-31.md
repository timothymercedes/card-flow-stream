# Owner choices — small balances and final Founder / Seller terms (Dec 31 2026)

Nothing here is active. Standard withdrawals are free today. The proposed schedule stays `wf-draft-3`
($1.00 flat under $20.00, 2% from $20.00 to $99.99, 1% from $100.00, instant 2%). No fee is switched on by any of this.
Square brackets are yours or a lawyer's to fill; none of the wording below is legal text.

## A. Balances of $1.00 or less (and any amount below Stripe's own minimum)

Today the prepared rule refuses these with "needs an Owner-approved exception" instead of taking the whole balance or
sending $0.00. One of the following has to be chosen before any fee can be switched on:

| Choice | What a seller with $0.80 experiences | Cost / risk to PullBid Live | Needs |
|---|---|---|---|
| A1. Free below a floor: no fee when the withdrawal is at or under [$1.00 / $2.00 / $5.00] | Withdraws $0.80, receives $0.80 | PullBid pays Stripe's payout price on it (published price about $0.25 + 0.25%; our contract price is unconfirmed) | The floor amount; agreement wording |
| A2. Minimum withdrawal of [$__] | Cannot withdraw until the balance reaches the minimum; nothing is taken | No fee income and no cost on small amounts; a new restriction sellers must be told about | The amount; agreement wording; notice |
| A3. Fee never more than [__]% of the withdrawal (for example half) | Withdraws $0.80, pays $0.40, receives $0.40 | Still below Stripe's payout price on very small amounts | The percentage; agreement wording |
| A4. One free small close-out per [month / account closure] | Withdraws $0.80 free once | Small, bounded cost | The period; agreement wording |
| A5. Keep the present behaviour | "Needs an Owner-approved exception"; you decide each case by hand | Manual work; sellers wait | Who decides and how fast |

Also yours to decide with these: whether the same choice applies to the 2% instant withdrawal, where Stripe's
published minimum fee is $0.50, so a small instant withdrawal costs PullBid more than the fee.
Not confirmed for our account (do not rely on it): Stripe's smallest allowed payout, our contract prices, and whether
a fee is kept when a payout fails or is returned.

## B. Before any withdrawal fee can start (unchanged list, for one decision round)

1. Stripe's written confirmation of our real payout prices and of a supported way to collect the standard fee.
2. The seller's binding consent wording for that collection [lawyer].
3. The notice period and the effective date [Owner + lawyer].
4. Whether the $100 step ($99.99 costs $2.00, $100.00 costs $1.00) is acceptable as disclosed.
5. Whether instant withdrawals launch together with standard.
6. Installing the prepared database change (rehearsed, switches nothing on) — separate approval.

## C. Final Seller terms still open

1. Seller Agreement amendment v0.3 (docs/policy-register/withdrawal-fee-amendment-DRAFT.md): approve, edit or reject; every bracket in it.
2. Seller-paid card processing on real Marketplace and Vault sales: today real payments keep buyer-paid processing until you release the setting; the estimate sellers now see follows whichever is in force.
3. The 5% column default on orders (finding D): a database default that predates the tiers. Harmless on paid orders (the fee step always records the real figure) but misleading on rows made any other way; removing it is a database change for your approval.
4. Test-mode withdrawals (finding 6): the withdrawal rule reads only real payout accounts, so a test seller can never request a test withdrawal. Making the rule environment-aware is a database change for your approval; the refusal now names the reason.
5. Timed release of an accepted offer when the same buyer bought another unit earlier (database twin of the fixed checkout defect): needs a reviewed database change.

## D. Final Founder terms still open (program stays closed and off)

No Founder term was written or changed. Still yours:
1. The Founder agreement text itself (only SYNTHETIC TEST TERMS exist, in the test copy).
2. Earnings share, monthly limit, hold days, conversion window, what counts as a converting referral.
3. Whether complimentary spins exist at all (they are recorded at approval today, shown as switched off).
4. Referred-seller bonus and referred-buyer credit: proposed only, not built.
5. Tax and identity requirements before any Founder payout; who approves payouts.
6. Opening applications, referrals, earnings and payouts are four separate switches; each needs its own decision.
