# PullBid Live — Comprehensive Platform-Wide Correction, Integration and Quality Assurance Work Order

Following your consolidated platform-wide audit, I am authorizing the comprehensive correction of the confirmed implementation defects and the underlying system inconsistencies.

This is not a request to repair individual pages independently. This is a platform-wide work order covering the frontend, backend, database, integrations, security, permissions, automation, mobile applications and all interconnected workflows.

Preserve our existing business rules, branding, approved features and legitimate customer records. Do not unnecessarily rebuild functioning systems or introduce new policies without authorization.

## Platform-Wide Data Integrity and Workflow Synchronization

Establish authoritative sources of truth for orders, payments, shipping, delivery, refunds, commissions, seller earnings, withdrawals, verification, notifications and account permissions.

Ensure that every transaction or status change is correctly reflected across all applicable customer dashboards, Seller Hub, Sales & Wallet, Owner Portal, Admin Portal, purchase history, order tracking, financial reports and notifications.

Every displayed count must match its corresponding records. Every clickable tab, filter, badge and financial summary must lead to the correct information.

Correct existing inconsistent records through evidence-based, auditable reconciliation. Do not fabricate missing events, timestamps or financial records.

## Seller Earnings, Financial Accounting and Withdrawals

Correct the underlying payout-lock lifecycle so completed refunds cannot leave sellers indefinitely restricted.

Investigate the confirmed $31.34 and $23.75 stale locks and identify any additional affected accounts. Prepare an auditable reconciliation for Owner approval before releasing existing financial restrictions.

Ensure that sellers can see:

- Gross sales and actual completed sales.
- Platform commission and the applicable percentage.
- Actual payment processing fees.
- Shipping charges and expenses.
- Refunds, cancellations and adjustments.
- Net earnings.
- Pending funds.
- Available earnings.
- Funds on hold and the specific reason.
- Available withdrawal balance.
- Withdrawal and bank payout history.
- Relevant dates and times.

Resolve the inconsistent $3.74 earnings and unavailable withdrawal balance. Investigate both the stale lock and the reported withdrawal-figures retrieval error.

Correct the commission-rate recording defect without changing legitimate historical commissions. Preserve the rate, tier, promotional eligibility and calculation applicable at the time of each transaction.

Investigate phantom orders, orphaned financial records, misleading gross sales totals and duplicate reconciliation jobs.

Clearly distinguish gross sales, refunded sales, cancelled order value and net realized revenue rather than silently combining or excluding amounts.

Verify that the withdrawal workflow functions for every eligible seller. Sellers must be able to request eligible funds on demand under our existing policy, without an unnecessary PullBid-imposed withdrawal minimum or mandatory payout schedule.

Distinguish platform payout eligibility from Stripe settlement availability.

Verify the withdrawal sender, payout execution job, duplicate-payment prevention, failed payout recovery and reconciliation. Do not activate live bank transfers or move actual funds without separate Owner authorization.

## EasyPost Exclusive Shipping Integration

EasyPost is our exclusive active shipping provider. Shippo is no longer being used.

Audit all 59 identified files referencing Shippo and every related function, dependency, webhook, scheduled job and integration.

Remove or deactivate active Shippo execution paths across shipping estimates, rates, label purchases, tracking, refunds, PB Trade, administration and shipping management.

Preserve legitimate historical Shippo records for accounting and audit purposes without allowing new Shippo transactions.

All supported shipping labels must be genuine postage documents obtained through the approved EasyPost integration. Never substitute an address sheet and represent it as paid postage.

If EasyPost cannot provide a requested shipping service, explain the actual limitation and present legitimate supported alternatives. Do not silently use another provider.

Shipping must accommodate eligible products across all departments, including different weights, dimensions, packaging requirements, shipping services and insurance requirements.

## Shipping Security and Label Fraud Prevention

Once a seller successfully completes package verification by scanning the package, immediately restrict access to the shipping label.

Enforce this restriction on the backend, not just by hiding frontend buttons.

For tracked packages, use the appropriate shipping barcode. For eligible untracked shipments, implement an internal, order-specific package verification identifier that cannot be mistaken for carrier tracking.

Prevent ordinary label access after verification, mailing, carrier acceptance, shipment or delivery.

If a legitimate reprint is required, allow the seller to submit a request for authorized administrative review. Record the reason, approving staff member, date, time and outcome. Any approved exception must be limited, audited and protected against self-approval and misuse.

Do not allow old download links or alternate endpoints to bypass these restrictions where technically controllable. Recognize that previously downloaded or printed copies cannot be remotely recalled.

Delivered orders must display completed transaction information rather than active Print Label or Download Label buttons.

## Tracked and Untracked Shipping Workflows

Correct the shipping tracker so each completed milestone is supported by its own recorded event.

Do not automatically mark printing, scanning, package verification or carrier acceptance complete merely because an order has subsequently been marked delivered.

For tracked shipments, display genuine carrier tracking events, including acceptance, transit, delivery date and delivery time.

For untracked shipments, clearly distinguish seller mailing confirmation, estimated delivery, buyer receipt confirmation and automatic order completion.

Implement the existing 14-day completion policy for eligible untracked orders without unresolved delivery issues, disputes or other applicable holds.

Provide buyer reminders, estimated delivery windows and accessible reporting options for packages that have not arrived.

Investigate suspiciously early receipt confirmations, including confirmations occurring seconds after mailing. Implement appropriate safeguards without arbitrarily introducing a new mandatory waiting period that conflicts with approved policies.

The four-hour payout eligibility period must begin after qualifying delivery confirmation or automatic completion under the applicable shipping policy.

Do not falsely describe automatic completion or buyer confirmation as carrier-confirmed delivery.

Correct seller trust calculations so qualifying completed untracked orders are appropriately recognized.

## Order Management Across Buyers and Sellers

Correct all mismatches between order counts and displayed results.

Delivered, cancelled, refunded, failed, expired, awaiting-payment, processing, shipped and local-pickup transactions must appear under their appropriate filters and history sections.

Ensure buyers and sellers can locate completed orders without having to guess which section contains them.

Display relevant order dates, payment dates, shipping dates, delivery dates, refund dates and transaction timelines.

Remove actions that are no longer appropriate for an order's current status, including the nonfunctional Mark Delivered button on carrier-tracked shipments.

Apply this consistently across Marketplace, Live Auctions, PB Store, PB Bazaar, PB Trade and Local Pickup.

## Multi-Category Marketplace Architecture

PullBid Live is a multi-category commerce and social platform. It is not exclusively a trading card or Pokémon marketplace.

Correct all category-inappropriate integrations, search logic, product enrichment, shipping assumptions, forms, inventory management and listing workflows.

Pokémon, Magic and Yu-Gi-Oh! APIs must only be called for their appropriate supported trading card categories.

General merchandise must never be submitted to unrelated trading card databases.

Audit the entire category architecture, including electronics, automotive, fashion, tools, home goods, beauty, toys, sports, collectibles and all other supported departments.

Correct PB Store and PB Hub navigation and filtering without duplicating orders or reopening restricted features without authorization.

## Listings, Media and Seller Eligibility

Investigate and correct all broken images, empty media URLs, invalid product thumbnails, missing avatars and incorrect media routing.

Ensure that product images are retrieved from the appropriate authorized source.

Use appropriate placeholders where optional images are unavailable, and enforce mandatory listing-image requirements where applicable.

Investigate duplicate, incomplete and invalid public listings, including the confirmed Sogeking listings.

Remove unauthorized demo and test listings from public visibility through a reversible, auditable process. Do not delete legitimate customer listings or transaction history.

Enforce seller approval, applicable agreements and required Stripe verification consistently across every listing creation and publication workflow.

Establish a reliable authoritative source for Stripe verification so outdated profile fields cannot incorrectly restrict verified sellers or authorize unverified sellers.

## Notifications and Needs Your Attention

Implement a consistent notification and actionable-alert system throughout the platform for regular users, buyers, sellers, employees, administrators and the Owner.

Every applicable navigation tab, menu and subsection must display accurate numerical badges when relevant unread notifications or outstanding actions exist.

Apply this to messages, support, disputes, reports, orders, payments, shipping, withdrawals, applications, staff responsibilities and other actionable areas.

At the top of each relevant page, provide a compact Needs Your Attention section with meaningful counts and clickable View Now actions leading directly to the correct filtered information.

Do not require users or staff to scroll through unnecessarily long pages to discover outstanding responsibilities.

Distinguish unread informational notifications from unresolved actionable tasks. Reading a notification must not falsely resolve an outstanding responsibility.

Correct notification categorization, pagination, unread totals, duplicate alerts and stale notification counts.

Investigate the reported 3,355 live notifications, 3,333 unread notifications and excessive new-device alerts.

Implement private testing broadcasts that do not notify followers, appropriate deduplication, cooldowns and reliable device recognition.

Prevent sandbox orders, internal regression tests and development activities from generating production customer notifications.

Provide an auditable method to clear confirmed testing noise without removing legitimate security alerts or customer history.

## Founder Program

Prepare the entire Founder Program for proper operation while preserving the existing disabled switches until explicitly authorized.

Preserve the three existing Legendary Founders, their approved $1,000 monthly individual limits and the program's current capacity.

Implement and verify the complete workflow covering:

- Public program information and eligibility.
- Registration and applications.
- Direct invitations.
- Founder agreements and versioned acceptance.
- Application review.
- Approval, waitlisting and rejection.
- Membership activation.
- Founder dashboards.
- Referral attribution.
- Earnings and monthly limits.
- Identity, tax and payout verification.
- Complimentary spins and eligibility.
- Withdrawal requests.
- Appropriate notifications and history.

Investigate the existing spin grants while the feature is disabled, and correct any inconsistency without removing legitimate approved benefits.

Correct the Founder Join loading state and ensure the agreement workflow is operational before applications open.

Founder earnings and seller earnings must remain separately accounted for.

Founder management remains an Owner-only responsibility protected by the Owner's personal staff code. Administrators who are also Founders must not be able to modify their own benefits, limits, eligibility or earnings.

Do not open applications or activate referrals, earnings, spins or payouts without separate authorization.

## Android and iOS Applications

Investigate and correct Android Google sign-in, native plugin registration, authentication callback handling and return-to-app behavior.

Customers must not encounter unnecessary Lovable branding during authentication. Use the approved PullBid Live identity and properly configured authentication domains, while allowing genuine Google or Apple authorization screens where required.

Verify Apple sign-in availability on Android through an appropriate supported authentication flow without breaking the functioning iOS implementation.

Correct the Android launcher icon and verify the Play Store testing branding configuration.

Preserve Remember Username and Keep Me Signed In functionality. Implement secure, optional biometric authentication, passkeys and password-manager support with explicit user consent and a reliable fallback.

Investigate the iOS passkey permission error.

Ensure that Live Auction and Flex Live controls, particularly the Back button, are positioned within safe, accessible screen areas.

Verify native cameras, microphones, scanners, file sharing, shipping-label printing, payment sheets and authentication on physical devices.

Distinguish fixes delivered through the website from changes requiring new Codemagic builds.

## Interface and Navigation Consistency

Audit all desktop, tablet and mobile layouts.

Correct excessive scrolling, redundant headings, clipped promotional text, truncated navigation labels, inaccessible controls, broken images, inappropriate empty states and inconsistent placement of important information.

Investigate the approximately 490-hour open timesheet and ensure the staff timesheet workflow handles abandoned or forgotten clock-ins correctly without silently creating unauthorized payroll adjustments.

Maintain PullBid Live's approved visual identity.

Important controls, alerts and relevant actions should be immediately accessible. Do not add unnecessary explanatory panels or repetitive content that increases page length.

## Security and Role-Based Access

Audit all database policies, server-side functions, API endpoints, scheduled jobs, webhooks, administrative permissions and account-specific access controls.

Verify the platform separately for guests, regular members, buyers, unapproved sellers, approved sellers, Founders, Support representatives, Moderators, Administrators and the Owner.

Preserve staff conflict-of-interest protections.

No user or staff member should be able to bypass permissions, approve their own restricted request, manipulate their own financial benefits or access unauthorized private records.

Investigate the identified loose seller update policy and perform a fresh comprehensive security review.

## Production Safety and Testing Requirements

Preview and production currently share a database. This must no longer result in development tests contaminating real customer records.

Establish a properly isolated regression-testing environment, or an equivalent verified isolation mechanism, with separate test records, Stripe test credentials, EasyPost test credentials and disabled production notifications.

Do not use legitimate customer accounts or production transactions as disposable test data.

Test complete workflows from beginning to end, including purchases, offers, auctions, payment failures, refunds, shipping, delivery, payouts, Local Pickup, PB Trade, PB Bazaar fulfillment, Founder applications, support, disputes and appeals.

Verify Live Auction and Flex Live separately from both host and viewer perspectives.

Test real role restrictions, exceptional conditions, duplicate events, invalid requests and recovery from integration failures.

Where physical devices or external credentials are required, identify the exact Owner action needed rather than reporting an unverified feature as working.

## Completion and Acceptance Requirements

This authorization covers the consolidated repair work and safe isolated testing. You may internally prioritize technical dependencies, but do not treat each page as a separate project or repeatedly fix the same underlying defect.

Apply corrections through shared, platform-wide logic wherever appropriate.

For every audit finding, provide its resolution, affected systems, files or database functions changed, reconciliation impact, evidence of successful testing and any remaining limitations.

Obtain separate Owner approval before activating financial sending, releasing existing financial holds, enabling Founder features, purchasing real postage, processing actual payments or publishing unverified changes.

Do not report that PullBid Live is launch-ready until all critical workflows, role permissions, data consistency and security requirements have been verified.

The objective is a reliable, secure, professional, interconnected platform that functions correctly for every authorized user, seller, customer, employee, administrator and Owner—not merely a collection of individually functioning pages.