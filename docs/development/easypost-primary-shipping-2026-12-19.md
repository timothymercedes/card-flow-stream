PULLBID LIVE — EASYPOST PRIMARY SHIPPING INTEGRATION

Approved to proceed with EasyPost as our primary shipping provider and Shippo as our backup, strictly in test mode.

Integrate EasyPost throughout our existing shipping infrastructure, including Smart Shipping, Smart Bundles, Smart Checkout, Seller Hub, Marketplace, Live Auctions, PB Store, PB Trade and Owner Finance.

Shipping requirements

* EasyPost handles eligible prepaid envelopes and tracked packages.
* Shippo serves as a backup for eligible tracked packages.
* Sellers print prepaid labels directly from Seller Hub without purchasing stamps or creating separate shipping accounts.
* PullBid centrally manages postage funds and shipping expenses.
* Use actual carrier rates rather than hardcoded shipping prices.
* Preserve existing seller shipping preferences, promotions and combined shipping rules.

Safety and financial safeguards

* Prevent duplicate label purchases and charges during provider failover.
* Verify envelope eligibility using weight, dimensions, thickness, rigidity and merchandise value.
* Do not treat Intelligent Mail Barcode scans as confirmed delivery for automatic payout releases.
* Preserve existing payout, insurance and signature confirmation requirements.
* Record all postage purchases, refunds, adjustments and provider transactions in the shipping ledger.
* Preserve existing Shippo orders, labels, tracking and financial history.
* Never silently upgrade an envelope to a more expensive package service.

Owner controls

Add shipping provider controls within the existing Owner shipping management area, allowing the Owner to monitor provider availability, expenses, wallet balances, failed transactions and reconciliation.

Allow the Owner to enable or disable each provider without affecting historical orders.

Verification

Complete all independently executable integration and regression tests in test mode.

Confirm whether our EasyPost account permits centralized postage purchasing for independent marketplace sellers. Identify any account restrictions or additional fees requiring direct confirmation from EasyPost.

Prepare a production verification checklist covering actual rates, prepaid envelope printing, tracked package fulfillment, webhook security, refunds and financial reconciliation.

Do not purchase real postage, fund either wallet, activate paid services, modify existing orders, remove Shippo or publish without my approval.

Report completed work, remaining blockers, test results and updated technical and business launch readiness percentages.

---
Owner answer, Dec 19 2026 12:47 UTC (rigid envelopes), verbatim:

Do not automatically classify every envelope containing a top loader as non-machinable.
Allow sellers to ship multiple trading cards in top loaders using standard First-Class Letter postage when the completed envelope meets USPS machinability requirements.
Calculate postage based on total packaged weight, thickness, dimensions, flexibility and applicable carrier requirements.
Only apply the non-machinable surcharge when required. Display the correct shipping cost before checkout.
The seller is responsible for additional postage resulting from incorrect packaging information.
