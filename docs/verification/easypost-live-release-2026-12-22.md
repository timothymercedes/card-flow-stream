# EasyPost real postage release — December 22, 2026

Owner authorized setting `EASYPOST_LIVE_RELEASED` to `true` (07:00 UTC). Set the same day. No postage was bought.

## Checked (preview, which runs on the app's own backend)
- Key in use: production (`EZAK…`), mode `production`. Shippo (test key) is left out while EasyPost is live, so a real order cannot get a test label.
- Real prices: one quote-only shipment (reference `release-verification-quote-only`) returned 11 production rates, cheapest USPS Ground Advantage $5.77; no label, no tracking number.
- Wallet: $6.93 before and after. Refill settings on the account: $20.00 when the balance reaches $0.00.
- Tracking notices, preview: a production-signed production notice for a shipment no order uses answered `ignored: order not found` (accepted and processed, nothing written). Unsigned: 401. Test-signed production notice: 401. Production-signed test notice: 401.
- Duplicate protection unchanged: one order lock (`label_purchase_started_at`), read-back of an unanswered purchase, backup only after a confirmed refusal. 107 shipping tests passed.
- EasyPost production webhook: enabled, pointing at `https://pullbidlive.com/api/public/hooks/easypost-tracking`.

## Not yet in effect
- The published site (pullbidlive.com) still answered `ignored: real postage is not released`: it receives the setting at the next publish. EasyPost sends notices only to the published site, so tracking for real labels is automatic only after publishing.
- No real label has been bought through Seller Hub, so a full order-to-delivery run is still unobserved.
- One paid order is waiting for a label; the postage ledger is empty.

## Dec 22 2026, 12:15–12:25 UTC
- Owner asked to publish. Publish requested 12:15 UTC. Up to 12:19 UTC the published site still answered `ignored: real postage is not released` to a production-signed notice (unsigned: 401), and still reported the Dec 21 version.
- 12:20 UTC: Owner chose to open real payments to every member; `LIVE_SELLER_SALES_RELEASED` set to `true`. A second publish follows so the site receives both settings.
- The site reports a publish at 12:21:34 UTC (version d470a8ca). At about 12:23 UTC pullbidlive.com answered a production-signed notice for a shipment no order uses with `ignored: order not found` (accepted and processed, nothing written); unsigned: 401; home page 200. A further publish was requested afterwards so the real-payments setting is certain to be included; that setting was not exercised with a real charge.
