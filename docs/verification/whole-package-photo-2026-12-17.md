# Whole-package Smart Scan photo — December 17, 2026

## Scope and status
Owner selected a separate wider photograph. Existing verified barcode/label capture remains unchanged. After the label scan, the seller can capture the sealed package through the same live camera, adjust up to eight opaque privacy masks, confirm all label/address/barcode details are covered, and save. Cancelling retains the label scan. The protected copy includes the Smart Scan stamp/reference/time and is enlargeable from the order photo. Opening it refetches authorized bytes.

The approved additive database support is applied in this project. Application changes are saved but **not published**. The separate Team Testing project is unchanged; this does not change PB-001002 or any financial record.

## Evidence
- Isolated local PostgreSQL rehearsal: seller scope, invalid metadata, carrier custody refusal, refunded and mismatched labels, first save, no-op replay, retained label/order fields, service-only execution. A concurrent carrier transaction proved the photo waits for the locked order and refuses after the carrier update commits. No real data was used.
- Cloud read-only permission check: shipment RLS enabled, anon/browser execution denied, service execution allowed.
- Tests: selected mask pixels become opaque while package pixels outside the regions remain recognizable; invalid regions and missing confirmation are refused. Server tests exercise JPEG rebuilding, seller authorization, buyer protected copy vs original refusal, definite-failure cleanup, losing-request cleanup without deleting a winner, and preservation on uncertain network results.
- Actual editor rendered in headless Chromium using a synthetic local camera stream: 1280×1800, 390×844, 844×390. Capture, privacy mask selection, confirmation reset, retake, full-screen bounds, no horizontal overflow and visible Save/Cancel passed. No upload/save request was sent in this screen check.
- Review findings corrected: linked-order serialization, current-label/refund checks, unique staging namespaces and safe cleanup. Uncertain RPC responses deliberately retain staged objects rather than risk erasing committed evidence; these require reconciliation if encountered.

## Still unverified
Physical iPhone camera behavior, an actual saved photo through hosted storage, and buyer viewing of that saved photo on a private test shipment. The synthetic browser camera check is not a physical-device or live end-to-end result. Existing close-up evidence cannot produce a genuine wider photograph, and new photos cannot be attached after carrier custody/delivery.

## Manual check (no paid service required)
After an authorized release of this change to the intended testing site, use a paid, open private test order that has not entered carrier custody. Scan its current label, step back and capture the full sealed package. Adjust masks to cover the entire label and any other addresses/barcodes; inspect the preview and confirm before Save. Open the buyer's order photo and verify the package remains recognizable, sensitive details are hidden and the number/time are visible. Verify Cancel/Retake on portrait and landscape iPhone views. Do not purchase a new label or create a real charge solely for this check.
