# Follow-up to the Dec 31 isolated run (database level)

The signed-in run recorded these as NOT RUN: Marketplace decline / expiry / seller withdrawal, the Vault payment time
running out, and a Vault item changed before acceptance. `run.sh` exercises the same database steps the screens call,
on a throwaway local PostgreSQL built from the structure snapshot, after first checking that the rehearsed functions
are byte-identical to the live ones (live-hashes of offer-payment-windows). It installs nothing and contacts nothing.

What this proves: the database rules. What it does not prove: the screens, notices and the payment provider's part
(a payment arriving after a hold was released is handled in app code with the provider, see paymentRecovery.server.ts);
those still need the sealed signed-in copy.

Not checked here: "another member cannot decline someone else's offer". The structure snapshot carries row rules for
orders only, so the rehearsal cannot show it. The live rule was read directly on Dec 31 2026: only the seller of an
offer may update it (policy "Sellers update offers", auth.uid() = seller_id), and the browser guard allows a decline only.

Finding for a separate database approval (not changed here): release_accepted_offer treats ANY paid order by the same
buyer for the same listing as "already paid", so the timed release of an accepted offer is refused when that buyer
bought another unit of the listing earlier. The app-side twin of this was fixed (offerOrdersSince); the database step
needs the same "since the offer was sent" limit in a reviewed migration.
