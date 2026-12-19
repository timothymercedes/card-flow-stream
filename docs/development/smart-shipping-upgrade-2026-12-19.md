# PULLBID LIVE — CONSOLIDATED PLATFORM-WIDE SHIPPING & SELLER EXPERIENCE UPGRADE

**Objective**

Implement a centralized, intelligent, customizable shipping and fulfillment system throughout the entire PullBid Live ecosystem.

This is a platform-wide upgrade, not an isolated Seller Hub or Live Auction adjustment. Review the existing infrastructure first, reuse working functionality, eliminate conflicting shipping logic and avoid unnecessary rebuilding or repetitive credit consumption.

## PullBid Smart Shipping

Create a centralized Smart Shipping system that connects Marketplace, Live Auctions, PB Store, PB Bazaar, PB Trade, Seller Hub, Cart, Checkout, Smart Checkout, Order Management and Owner Finance Center.

All applicable shipping calculations, eligibility rules, postage purchasing, shipping promotions, package management and financial reconciliation must use consistent backend logic while respecting each division's fulfillment requirements.

The $0.78–$0.80 untracked envelope option must never become the universal shipping rate throughout the platform. It is exclusively for eligible letter-sized merchandise that meets carrier requirements and PullBid protection policies.

Support calculated carrier rates, tracked shipping, untracked envelopes, expedited shipping, custom flat rates, seller-funded free shipping and local pickup.

## Customizable Seller Shipping Profiles

Create a centralized Shipping Center within Seller Hub where sellers can create, edit, duplicate, save and reuse multiple shipping profiles.

Allow sellers to customize:

- Profile names and descriptions.
- Preferred eligible carriers and shipping services.
- Package types and shipping size presets.
- Estimated package weight and dimensions.
- Calculated or custom flat-rate shipping.
- Seller-funded free shipping.
- Combined shipping preferences.
- Additional-item shipping discounts.
- Free shipping spending thresholds.
- Product-specific shipping promotions.
- Available expedited shipping upgrades.
- Handling times within PullBid's existing fulfillment deadlines.
- Shipping origin addresses and eligible destinations.

Allow profiles to be assigned to individual products, product categories, store defaults and individual live shows.

Seller customization must never override mandatory carrier requirements, tracking, insurance, signature confirmation or buyer and seller protection policies.

## Live Auction Smart Shipping

Do not require sellers to prepare inventory before going live. PullBid must support both prepared inventory and spontaneous selling during an active broadcast.

Sellers must be able to create auctions immediately without leaving, pausing or interrupting their broadcast.

Create a compact, one-tap shipping selector within the live auction creation interface:

- Envelope.
- Small package.
- Medium package.
- Large package.
- Oversized or special handling.
- Custom saved shipping profiles.

Each preset must have clearly defined package limits, eligible shipping services and pricing rules.

Allow sellers to remember their previous shipping selection so they do not need to configure shipping repeatedly when selling similar merchandise.

Do not require sellers to manually enter weight, dimensions or individual item quantities for every auction. Use predefined shipping profiles and reasonable package estimates, with optional manual corrections when needed.

Support sellers switching between completely different merchandise types during the same broadcast.

For example, a seller may auction one trading card, a bulk collection of 100 cards, sneakers, clothing, electronics and other merchandise within the same live show.

Shipping must reflect the entire auction lot, not simply the product category or the number of auction transactions.

## PullBid Smart Bundles

Implement intelligent buyer-specific shipping bundles connected to Smart Shipping and Smart Checkout.

When a buyer wins an auction, create or update their virtual shipping package for that seller and live show.

When the same buyer wins additional items:

- Determine whether the merchandise can safely ship together.
- Check remaining package capacity.
- Recalculate the appropriate shipping service.
- Apply eligible combined shipping discounts.
- Calculate additional shipping charges only when necessary.
- Upgrade the package or shipping service when required.
- Create separate packages when merchandise cannot safely be combined.
- Prevent duplicate shipping charges.

Support bulk merchandise sold within one auction and combined merchandise purchased through multiple auctions simultaneously.

Do not automatically charge full shipping for every auction win.

Buyers must see the applicable shipping terms and estimated additional shipping charges before placing a bid.

Any additional charges must remain within the buyer's authorized payment terms. Never silently increase previously agreed charges.

After the live ends, sellers should see organized buyer shipping bundles inside Seller Hub, with all included purchases, package recommendations, shipping charges, fulfillment deadlines and postage creation options.

## Live Show Shipping Customization

Allow sellers to establish independent shipping preferences for each live show without permanently changing their Marketplace shipping settings.

Support:

- Automatic Smart Shipping.
- Custom flat-rate shipping.
- Seller-funded free shipping.
- Combined shipping discounts.
- Free shipping after a spending threshold.
- Limited-time shipping promotions.
- Product-specific shipping promotions.
- Custom shipping profiles.
- Buyer-paid expedited shipping upgrades.

Allow shipping settings to be adjusted during an active broadcast through desktop, mobile and Companion Mode.

Changes must apply prospectively and must not unfairly modify previously agreed purchases.

Clearly identify who funds each shipping discount or promotion.

## Untracked Envelope Postage Investigation

Investigate legitimate printable untracked letter postage integrations before implementing a permanent physical-stamp or seller reimbursement solution.

Evaluate whether the existing shipping provider or another compatible provider can support printable USPS letter postage without requiring tracking.

The preferred workflow is:

Buyer pays shipping through PullBid, PullBid manages the shipping funds, postage is purchased through the appropriate provider, and the seller prints the postage and prepares the envelope.

Untracked shipping does not mean that postage should be missing or that the seller should automatically receive the shipping funds as earnings.

Investigate available providers, integration requirements, transaction costs, subscription requirements and actual supported postage services.

Do not activate a paid subscription or purchase postage without approval.

If printable untracked postage is unavailable or financially impractical, present alternative workflows for approval before implementing a permanent solution.

Reconcile the $0.78 and $0.80 shipping amounts and explain any difference.

## Shipping Status Accuracy

Selecting a shipping rate must never automatically mark an order as shipped.

Distinguish between:

- Payment confirmed.
- Preparing shipment.
- Postage or shipping label created.
- Ready to ship.
- Seller-confirmed mailing for eligible untracked shipments.
- Carrier acceptance for tracked shipments.
- In transit.
- Delivered.
- Completed.

Never begin payout eligibility based solely on selecting a shipping rate or creating a label.

Investigate order PB-001079, which was marked shipped without postage being purchased or a shipping label being generated.

Identify whether other orders were affected by the same behavior.

Do not modify this order, release funds, purchase postage or issue refunds without my approval.

## Shipping Financial Management

Shipping funds must be clearly separated from merchandise revenue, platform commissions, seller earnings, processing fees and sales tax.

The Owner Finance Center must provide accurate reconciliation of:

- Buyer-paid shipping.
- Actual postage expenses.
- Seller-funded shipping.
- Shipping promotions.
- Combined shipping adjustments.
- Postage refunds.
- Shipping underpayments and overpayments.
- Carrier adjustments.
- Shipping funds awaiting fulfillment.

Apply the existing seller responsibility policy for shipping underpayments where applicable.

Do not automatically distribute unused shipping funds as seller earnings. Present a transparent reconciliation policy for approval, including how legitimate overpayments should be handled.

## Seller Hub Mobile and Desktop Layout

Redesign Seller Hub so that Needs Your Attention is the first section immediately below the header, before financial summaries, analytics or other content.

Prioritize overdue shipments, disputes, paid orders requiring fulfillment, pending offers, pickup appointments, account restrictions and other actionable responsibilities.

Avoid duplicate task counts and display a clear all-caught-up state when no action is required.

The remaining overview layout should follow this order:

- Quick Actions.
- Wallet and Earnings.
- Sales Performance.
- Recent Activity.
- Seller Growth and Tier Progress.
- Store Performance.

Create a responsive, compact black-and-gold mobile experience with dedicated seller navigation for Overview, Orders, Listings, Live, Wallet and More.

Order cards should clearly display product images, order status, shipping deadlines and the appropriate primary action.

Integrate the Shipping Center and Smart Bundles directly into Seller Hub.

## Unpaid Live Auction Wins

Review the entire unpaid auction lifecycle, particularly when a live show ends.

Unpaid auction wins must never remain indefinitely active, appear as completed sales or generate seller earnings.

Investigate and correct order timelines that incorrectly display Payment Confirmed when payment has not been received.

Present the appropriate end-of-show payment recovery and expiration workflow for approval, including whether unpaid wins expire immediately or receive a limited payment recovery window.

Prevent duplicate charges, release unused authorizations appropriately, notify affected buyers and sellers, and restore eligible inventory when unpaid purchases expire.

## Platform-Wide Consistency

Review every area displaying or calculating shipping, including product cards, listing pages, seller stores, live auction screens, buyer bidding interfaces, carts, checkout, order details, shipping labels, notifications, wallets, financial reports and administrative portals.

Eliminate misleading universal shipping prices, inconsistent shipping calculations, duplicated shipping logic and conflicting fulfillment statuses.

PB Bazaar must continue to respect supplier-specific shipping and fulfillment requirements rather than incorrectly applying Marketplace seller shipping rules.

Local pickup-only purchases must never receive a shipping charge.

Preserve existing working shipping integrations, verified USPS tracking automation, payment protections, local pickup security and established fulfillment policies.

## Verification and Release Requirements

Before implementation, audit the current infrastructure and identify what already exists, what is incomplete and what requires modification.

Implement the approved functionality as one coordinated upgrade rather than disconnected patches.

Verify mixed-product live auctions, spontaneous auction creation, bulk card lots, combined purchases, custom shipping profiles, shipping promotions, tracked and untracked shipments, expedited shipping, mobile Companion Mode, supplier fulfillment and local pickup.

Verify accurate financial reconciliation and ensure shipping changes do not introduce duplicate payments, incorrect seller earnings, premature payout eligibility or unauthorized charges.

Test desktop and mobile experiences, including authenticated buyer and seller workflows.

Resolve outstanding security and regression findings before release.

Provide a complete implementation and verification report identifying completed functionality, test results, unresolved limitations, database changes and any remaining manual production tests.

Do not publish, activate new paid services, execute unauthorized financial transactions or apply production database changes requiring my release approval until I have reviewed the results.