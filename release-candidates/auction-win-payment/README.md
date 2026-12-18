# Auction win payment notices and unpaid-win rule — NOT APPLIED

Waits for the Owner's release review (answered Dec 18 2026: "With my release review").

What changes when applied (`apply.sql`, one transaction, no rows changed, no money moved):

1. When an auction ends, the seller is told the win is **awaiting payment** and not to ship. The "Paid" notice comes only when the payment is confirmed (already in the app code).
2. The winner's notice and message point to the show or **Payment Required** in My Orders, never the cart, and never read "Bid #1".
3. An item the host did not name is recorded as "<show name> · Item N".
4. A buyer can no longer delete an unpaid auction win. Unpaid Marketplace orders stay removable as today.

Rehearsal: `bash run.sh` on a throwaway local database built from the structure copy of the live one — 22 of 22 checks passed (`rehearsal-output.txt`). `before.sql` is the exact definition read from the live database on Dec 18 2026 23:43 UTC; `rollback.sql` restores it and keeps every order.

Until this is applied: sellers still receive the old "Sold" notice at the end of an auction (the new paid-sale alert arrives as well once payment is confirmed), and buyers can still delete an unpaid win.
