# Shipping — work under the Owner's approvals of Dec 19 2026 13:49 UTC

Environment: saved project (preview) and the shared database; EasyPost TEST key, Shippo TEST key. Nothing published.
No real postage, no wallet funded, no paid service, no existing order or balance changed.

| Item | Result |
| --- | --- |
| Provider on/off switches | Applied (migration 0268) after a 28/28 rehearsal; both on; no history line; orders unchanged (11 orders) |
| Seller-owed postage collection | Applied (migration 0269) after a 97/97 rehearsal with the live order rules on; on; 72 hours; counts orders paid from 14:20 UTC; 0 charges |
| Independent review | 1 high finding (a zero shipping line read as free shipping on letter postage) fixed; Live stored price no longer counts as free shipping |
| Tracking notices | Signed, size-limited, once each, real-postage notices ignored until release, delivery confirmed against EasyPost's record; test-mode address registered; unsigned call answers 401 on the preview address; arrival of a signed test notice not confirmed |
| Envelope rule | No card count; weight 3.5 oz, thickness 1/4 inch, size, stiffness, $20 value |
| Translations | 129 seller-facing sentences in six languages; Owner cards stay English |
| EasyPost test mode | 43/43 (14:20 UTC); two earlier runs the same hour failed the same 3 late checks and passed when run alone |
| Full regression | 4,035 passed, 0 failed, 9 skipped (isolated payment tests) |
| Screens (1280 and 420 px, signed in as the Owner) | Amounts Owed postage panel, Owner postage card, stored switches, Shipping Center in Spanish: passed |
| PB Bazaar | No shipping-provider code reaches it; 153 Bazaar tests passed |

Not verified: a real postage charge collected from real earnings; the listing form and Live room buttons in a
browser; production tracking notices (need publishing); payouts on the legacy charge model with a kept amount.
