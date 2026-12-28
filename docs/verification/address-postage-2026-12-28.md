# Strict addresses and simpler envelope postage

Checked Dec 28 2026 in the local main-project preview; not published. Earlier reference commit: 0a83e92c.

- Shipping addresses is the first Account entry in Settings. Cart Change opens the existing address form inline.
- The profile editor reuses the same verified shipping-address save. US addresses must receive a positive EasyPost check on every server save; Save anyway is removed. No answer or carrier failure prevents saving.
- Marketplace/PB Store checkout, direct auction charging, Live offer/Smart Checkout authorization and PB Bazaar checkout verify their delivery destination before starting a new payment. Existing label verification remains. Local Pickup and international validation rules are unchanged.
- Envelope measurements remain estimates until the seller confirms the finished envelope; the fields open under Adjust size / weight. Only a known listing or show stiffness choice is preselected. Confirmation starts the read-only quote automatically. Editing package data clears the price and requires another confirmation. Generate Shipping Label remains an explicit purchase at the displayed amount.

## Evidence

161 tests passed across eight address/settings/shipping/translation files, including unavailable/failed checks, repeat save refusal, exact caller address saves, read-back mismatch, legacy-address payment refusal and snapshot selection. Independent review: clean, 0 critical/high findings.

The retained browser script is scripts/address-postage-browser.py. It passed at 1280×1800 and 420×912 with browser-only fixtures and all external requests and real mutations blocked. Checks cover Settings placement, strict save refusal/no Save anyway, inline cart Change, compact envelope fields, recorded stiffness default, automatic quote and re-quote after an adjustment. Simulated $0.78 is a test answer, not a current USPS quote. Compilation: build OK.

## Limits

No customer address or order was changed; no payment, label purchase, refund, migration or publication occurred. This turn did not prove a positive real-provider address-save/payment/postage journey. Strict checking affects subsequent saves and new payment attempts; it does not repair historical paid-order addresses or certify all stored profiles. Existing order snapshot and profile address storage remain separate; this work does not rewrite unpaid or paid order snapshots when the default profile address changes. Multiple saved delivery addresses were not added (the existing form manages one default address). Overall launch readiness remains unverified.
