# PullBid Live — Seller Hub, Order Management & Live Auction Upgrade

I want a platform-wide organization and usability upgrade. The current Seller Hub and My Purchases & Orders pages are too cluttered, require excessive scrolling, and mix active transactions with historical records.

The goal is a professional, modern, scalable system that is equally easy to manage with 5 or 500 orders.

## 1. Seller Hub Redesign

Maintain PullBid Live's premium black-and-gold branding with consistent spacing, rounded cards, clean icons, readable text and responsive layouts.

The dashboard must follow this exact order:

1. Needs Your Attention
2. Quick Access
3. Universal Seller Search
4. Business Overview
5. Seller Performance
6. Sales Analytics
7. Seller Tier & Benefits
8. Wallet & Payouts
9. Inventory & Listings
10. Live Auctions
11. Shipping Center
12. Local Pickup
13. Store Management
14. Disputes & Returns
15. Recent Activity

Every major management section must have its own compact, clickable box that opens its dedicated management page. Do not display all the detailed information on the main dashboard.

## 2. Needs Your Attention

This must be the first section, above Quick Access and the search bar.

Display real-time actionable alerts for:

- Orders awaiting shipment
- Offers awaiting response
- Local Pickup appointments
- Open disputes and claims
- Failed transactions requiring seller action
- Account restrictions or verification requirements
- Other urgent seller responsibilities

Every alert must be clickable and open the relevant filtered records.

When no action is required, display a compact green “You're all caught up!” message.

## 3. Quick Access

Provide compact, clickable shortcuts for:

- Create Listing
- Go Live
- Manage Orders
- Offers
- Shipping
- Withdraw Funds
- Inventory
- Analytics
- My Store

Position Quick Access immediately below Needs Your Attention.

## 4. Universal Seller Search

Create a dedicated search bar that works across the entire Seller Hub.

Sellers must be able to search by:

- Product name, SKU or listing ID
- Buyer username
- Order number
- Tracking number
- Shipping label
- Live auction name or date
- Offers and counteroffers
- Inventory and drafts
- Refunds and disputes
- Payout transactions

Group results by category. Clicking a result must open the actual corresponding record.

Enforce seller-level permissions so sellers cannot search another seller's private business information.

## 5. Seller Performance

Seller Performance must have its own clickable dashboard box and dedicated details page.

Include:

- Seller rating
- Order completion rate
- On-time shipping rate
- Cancellation rate
- Dispute rate
- Average response time
- Customer satisfaction
- Historical performance trends

Use genuine transaction data. Display unavailable metrics appropriately rather than inventing scores.

Keep Seller Performance separate from Sales Analytics and Business Overview.

## 6. Sales Analytics and Seller Benefits

Provide dedicated pages for:

- Gross sales
- Net earnings
- Platform commissions
- Payment processing fees
- Shipping expenses
- Refunds
- Daily, weekly, monthly and custom date-range reports
- Sales by platform division
- Current seller commission tier
- Progress toward the next tier
- New seller 5% promotional eligibility and remaining benefits

Preserve all existing approved commission and promotional rules.

## 7. My Purchases & Orders — Buyer Redesign

Separate the buyer's experience into clear, clickable sections:

- Payment Required
- Active Offers
- My Orders
- Track Packages
- Local Pickup
- Purchase and Offer History

Expired, declined, cancelled and completed offers must not occupy the main purchases page.

Keep active transactions at the top and historical records in dedicated sections.

Provide search, sorting, pagination, date filters and division filters for Marketplace, Live Auctions, PB Store, PB Bazaar, PB Hub, PB Trade and Local Pickup wherever applicable.

Use compact order cards with expandable details instead of oversized cards.

## 8. Live Auction Payment Rules — Important

Live Auction wins must only be payable during the active live show.

- Automatically attempt payment when a buyer wins.
- If payment fails, immediately notify the buyer inside the live stream.
- Allow the buyer to update their payment method and retry without leaving the live.
- Display paid, unpaid and processing wins to the host in real time.
- Unpaid Live Auction wins must never enter the regular Marketplace cart.
- Warn the host about unpaid wins before confirming End Live.

When the host officially ends the live:

- Successfully paid orders move into the seller's fulfillment queue.
- Unpaid wins expire immediately.
- Expired items become available for the seller to relist or auction again.
- Remove all Pay Now buttons for expired Live Auction wins.
- Do not provide a 30-minute, 3-hour or any additional payment grace period after the show ends.

A temporary connection failure must not automatically end the show or expire wins.

For payments already processing when the show ends, reconcile the final payment result before releasing inventory. Prevent duplicate charges and duplicate orders.

Apply these rules separately from Marketplace offer and counteroffer payment deadlines.

## 9. Live Auction Sales Management

Every live show must have its own dedicated sales summary containing:

- Total sales
- Items sold
- Paid wins
- Unpaid and expired wins
- Cancelled transactions
- Buyer information
- Combined shipping
- Gross sales and net seller earnings
- Fees
- Recorded live sale evidence

Preserve historical records for disputes, accounting and auditing.

## 10. Bulk Order Management

Make the Seller Hub scalable for high-volume sellers.

Include:

- Bulk order selection
- Bulk shipping label printing
- Combined shipping for eligible orders
- Packing slips
- Order export
- Shipment tracking
- Bulk fulfillment actions where appropriate
- Clear exception handling

Do not automatically purchase additional postage through ordinary navigation or bulk selection.

## 11. Platform-Wide Design Consistency

Apply consistent organization across all relevant buyer, seller and owner management areas.

Requirements:

- Desktop, mobile and tablet optimization
- Clickable dashboard boxes
- Compact cards
- Dedicated management pages
- Consistent status colors
- Clear navigation and back buttons
- Search, sorting and pagination
- No duplicated sections
- No broken buttons or placeholder functionality
- No unnecessary test-mode options in production

## 12. Implementation and Verification

Audit existing components before building. Reuse working functionality instead of creating duplicate systems.

Preserve existing orders, payment records, inventory, offers, shipping labels, tracking numbers, payouts, permissions and historical data.

Investigate and correct old unpaid Live Auction records that incorrectly remain payable, including the issue shown in my recording. Reconcile their actual payment status before making corrections.

Enforce payment deadlines and permissions on the backend, not only through the interface.

Do not delete transaction history, trigger real charges, issue refunds or purchase postage during verification.

Verify all functionality on desktop, mobile and tablet, and provide a summary of what was completed, what was verified and anything that still requires attention.

This should be one coordinated organization and functionality upgrade, not another series of disconnected fixes.