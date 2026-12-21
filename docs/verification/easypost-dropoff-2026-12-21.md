# EasyPost real-postage drop-off verification — December 21, 2026

## Owner-reported drop-off

At 20:47 UTC on December 21, 2026, the Owner reported physically dropping off both existing December 20
real-postage test shipments at USPS earlier that day:

- the $0.78 USPS First-Class envelope; and
- the $5.77 USPS Ground Advantage tracked package, tracking `9400136208192325875717`.

This is an Owner report, not a carrier acceptance scan or delivery proof. These are the existing December 20
labels, not the separate December 21 sandbox label marked VOID.

## Read-only checks

Checked at 2026-12-21T20:49:30Z using EasyPost production GET requests, read-only database queries and published
server-log reads. No shipment, order, ledger, code, release setting or publication was changed.

### Tracked package

- EasyPost shipment: `shp_c1e3dbecd07d423aa2f2a2b90c5cc855`.
- EasyPost tracker: `trk_7f975ed575914428ac873df11ab16bc4`.
- Carrier/service and postage: USPS Ground Advantage, $5.77.
- Provider status: `pre_transit`.
- Only recorded tracking detail: `SHIPPING LBL CREATED USPS AWAITS ITEM`, dated 2026-12-20T01:57:00Z,
  with status detail `label_created`.
- Tracker record last updated: 2026-12-21T06:25:07Z.
- Carrier acceptance, in-transit and delivery events: none recorded.

### Untracked envelope — assessed separately

- EasyPost shipment: `shp_13c2f2be005b4801a258253f3917fb0d`.
- EasyPost tracker: `trk_0baae9db3cd14ce386a1ed45c688f421`.
- Carrier/service and postage: USPS First-Class letter, $0.78.
- Provider status: `unknown`; tracking-details list is empty.
- Tracker record last updated: 2026-12-20T01:56:56Z.
- Its internal Intelligent Mail barcode identifier is not an ordinary public USPS tracking number.
- No acceptance or delivery scan is recorded. Any future letter scan remains informational only and is not
  delivery proof or a reason to change order or payout state.

### Webhook and automatic-workflow evidence

- EasyPost has an enabled production webhook for
  `https://pullbidlive.com/api/public/hooks/easypost-tracking`; its production signing secret is configured.
- EasyPost's Events read returned no events for these shipments since December 20.
- The database contains no EasyPost processed-event rows, carrier-event claims, shipment events or matching
  error logs for this exercise since December 20.
- Neither EasyPost shipment nor tracking identifier is linked to an order or shipping-ledger entry.
- Published server logs for the available last-hour window contain no EasyPost/tracker entries. This limited
  window cannot prove whether an earlier webhook request arrived, but there is no evidence that one was processed.
- The existing handler deliberately ignores real-postage notices while real postage is not released. The release
  setting remains unconfigured, and this check did not change it.

## Result

**Automatic carrier-acceptance detection: NOT DETECTED — PENDING.**

The tracked package remains at `pre_transit` with only its label-created event. The envelope remains separate at
`unknown` with no scan history. Both stay pending until a genuine carrier event arrives; the Owner's drop-off
report does not substitute for one.

No order was marked shipped or delivered, no order status was changed, no postage was bought, no label was
refunded or voided, no code was edited, live mode was not released, and nothing was published.
