# Dec 29 follow-up verification

## Released version
pullbidlive.com returns HTTP 200. Publish settings report commit 946d0064100c328921fc23e183a9debdc4463c06,
published 2026-12-29T20:53:11.464842Z. The site's actual JavaScript contains the routine-new-device review control,
Promotion alerts, Order help requests and Overdue and refunds due; not Orders needing attention.

## Actual persisted staff cases
Read-only after the 21:00 UTC scheduled job:
- PB-001000: one open cancelled_refund_due case, opened 21:00:17 UTC.
- Four notices, four distinct recipients, all four current Owner/Admin accounts; zero non-staff recipients and no duplicate notices.
- No buyer/seller notices for that order since 21:00. No customer notice, refund or other mutation made by this check.
- PB-001085 remains inside its actual shipping deadline (Dec 31 01:21:05 UTC); no overdue case is expected.
- Signed-in preview using the real stored rows displays `1 Overdue shipments and refunds due`. View Now opens filter=exceptions.
- The case list and security investigations require the personal staff code; not bypassed. Their rendered protected lists and
  security badge/queue agreement are not verified. Security count correctly stays unknown while code is locked.
- Live security rows: 1,115 open low-risk new-device events, three medium new-country events, 56 accounts with open events.
  These counts have different units from the security investigation badge (accounts, not individual events).
- No bulk security review performed. The review UI invalidates both security-alerts and management-attention after success.

## Isolated tests
- staff-order-exceptions: 55 checks plus switch-off/on and rehearsal-only removal pass. Includes deadline extensions,
  shipping/refund closure, partial refund staying open, no customer notices, repeat runs, staff codes and self-interest refusal.
- label-file-lock: 30 checks plus failed-file-write transaction rollback, switch-off/on and rehearsal-only removal pass.
- Full suite before the independent review fix: 4,839 passed, 9 skipped. Final focused tests exercise the review correction.
- Independent review: one high finding, blank-category cards routed to Pokemon pricing despite generic matching.
  Corrected enrichPrices, retryPricing, applyManual and applyMatch to send the same normalized category/game.

## Release boundary and approval
No migration or publication in this request. Existing standing separate approval remains required for shared production changes.
The label repair is prepared at apply.sql; no backfill. Existing live orders have no label_url to move.
Proposed staff reprint authorization is one-use, valid 30 minutes, personal-code-gated Owner/Admin, written reason, no
self-approval, no closed-order access, audit and seller notice only when a real staff authorization occurs. The 30-minute
limit is a proposal, not an already-approved business rule; Owner must approve it or specify the limit before release.
Production undo is recovery.sql only (records kept); rollback.sql is rehearsal-only and refuses with records present.
Previously printed/downloaded carrier files cannot be recalled. Physical print/reprint and protected staff screens require Owner checks.
