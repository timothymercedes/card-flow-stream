# STATE OF EMERGENCY — COMPLETE CONSOLIDATED WORK LIST

This is the complete consolidated scope of work. Every previously approved requirement remains mandatory. The latest clarifications supplement the existing assignment and do not replace, narrow or cancel any previous requirements.

**Preserve Previously Completed Work**

- Enlarged desktop and mobile homepage cards.
- Improved thumbnails, avatars, typography and engagement controls.
- Canonical My Store and My Storefront navigation.
- Multi-category storefront Trade previews.
- Community composer GIPHY integration.
- Shared-message synchronization improvements.
- Vault announcement grouping and privacy protections.
- Marketplace inventory reservations and double-sale prevention.
- Counteroffer negotiation and expiration rules.
- Dedicated Recently Sold and Trending pages.
- Public Vault discovery.
- PB Hub presentation improvements.
- Discover Live navigation improvements.
- Individual staff authorization and recovery mechanisms.

**Platform Visual Improvements**

- Prioritize page layouts and visual improvements.
- Maintain desktop Community cards approximately 540–580px wide and 300–340px high.
- Maintain mobile cards occupying approximately 90–95% of the available width.
- Maintain substantial 110–130px announcement thumbnails where appropriate.
- Enlarge internal content proportionately, including avatars, typography and engagement controls.
- Eliminate unnecessary empty space.
- Maintain consistent professional layouts throughout all applicable pages.
- Preserve all existing engagement functionality.

**Homepage Discovery and Navigation**

- Independently browsable horizontal content sections.
- Up to ten eligible entries per applicable section.
- Section header View All links and end-of-row View All cards.
- Appropriate content ranking and automatic refresh.
- Entity-based duplicate prevention.
- Fair seller and member exposure.
- Strict separation between Community posts and Reels.
- Preserve approved desktop and mobile navigation.
- Preserve Vault and profile accessibility.
- Maintain the distinction between Live Auction and Flex Live.

**Horizontal Carousel Navigation**

- Remove visible horizontal scrollbars throughout the platform.
- Provide stationary, vertically centered desktop navigation arrows.
- Hide arrows when their respective scrolling direction is unavailable.
- Hide both arrows when all content fits.
- Preserve natural mobile finger-swiping.
- Prevent page-level horizontal overflow.
- Apply these requirements to nested galleries, Community announcements, Vault previews and applicable discovery sections.

**Automatic Content Loading**

- Replace manual Load More buttons with automatic incremental content loading.
- Apply throughout Community, Marketplace, Reels, Vault, storefronts, search results, followers, following, Saved Center and other applicable pages.
- Preserve search, sorting, filtering and permissions.
- Prevent duplicate entries and unnecessary requests.
- Preserve scroll position.
- Provide unobtrusive loading indicators.
- Handle connection failures gracefully.
- Stop loading when no further results exist.

**Shopping Cart and Checkout Redesign**

- Enlarge product thumbnails to approximately 96–128px where appropriate.
- Improve typography, pricing visibility, spacing and action buttons.
- Display actual seller profile pictures and usernames.
- Link seller identities to their storefronts.
- Remove redundant Back and Close navigation controls.
- Maintain professional desktop and mobile layouts.
- Preserve combined shipping and inventory reservation protections.
- Prevent sold or unavailable items from remaining purchasable.
- Preserve the established $0.80 shipping charge and all approved shipping rules.

**Accepted-Offer Payment Interface**

- Actual product imagery.
- Original asking price.
- Final agreed price.
- Calculated savings.
- Clear reserved-item status.
- Live 30-minute payment countdown.
- Visual countdown progress bar.
- Itemized merchandise, shipping, processing fees and sales tax.
- Complete checkout total.
- Pay Now and Cancel Offer actions.
- Server-based expiration timestamps that never reset.
- Correct cancellation, expiration and inventory restoration.
- Competing-offer handling and late-payment reconciliation.
- Accurate seller-facing Awaiting Payment status.
- Consistent functionality across cart, My Offers, Seller Hub, listings and applicable payment interfaces.

**Complete Counteroffer Negotiation**

- Actual buyer and seller avatars and usernames.
- Product imagery and listing information.
- Original asking price and initial buyer offer.
- Latest proposed price.
- Remaining counteroffers.
- Live negotiation countdown and progress bar.
- Clear indication of whose turn it is.
- Complete chronological negotiation history.
- Accept, Counteroffer and Decline actions.
- Three additional buyer counteroffers after the seller's first counteroffer.
- Fixed 30-minute negotiation window without resets.
- Separate negotiation and accepted-offer payment timers.
- Permanent offer history.
- Accurate notifications and inventory protections.

**Processing Fees and Destination-Based Sales Tax**

- Use the existing server-side Stripe Tax integration.
- Replace incomplete hardcoded state-level tax calculations.
- Calculate applicable state, county, municipal and special jurisdiction taxes.
- Preserve merchandise classifications, exemptions and taxable shipping rules.
- Itemize applicable processing fees before payment authorization.
- Ensure displayed totals match actual charged amounts to the exact cent.
- Preserve the tax liability ledger.
- Keep collected taxes separate from platform revenue.
- Avoid unnecessary repeated tax calculations.
- Account for existing Stripe Tax usage-based charges.
- Do not introduce new subscriptions or change approved fees.
- Never silently substitute inaccurate flat-rate calculations.

**AI Product Presentation Imagery**

- Extend the existing Vault AI presentation imagery system across eligible Marketplace listings, storefronts, Vault, PB Trade and applicable discovery sections.
- Automatically reuse accurate catalog-matched AI imagery.
- Avoid unnecessary image regeneration.
- Preserve the mandatory minimum of two authentic physical item photographs for applicable member listings.
- Permanently label AI-generated presentation covers.
- Clearly distinguish presentation imagery from authentic photographs.
- Never misrepresent merchandise condition, authenticity or grading.

**Storefront and Trade Functionality**

- Preserve My Store and My Storefront as the same canonical public storefront.
- Maintain Seller Hub and Manage Listings as separate management tools.
- Make every eligible storefront Trade item clickable.
- Display complete merchandise-category-specific previews.
- Include eligible Vault items and Marketplace listings accepting trades.
- Provide direct trade proposals that preselect the exact item.
- Preserve valuation privacy, inventory locks and two-sided consent.
- Support all applicable merchandise categories, not exclusively trading cards.

**Repost Functionality**

- Reposted content must appear immediately in the member's profile Posts tab.
- Reposted content must appear in the Community feed according to applicable visibility rules.
- Display Reposted by @username with the actual member avatar.
- Preserve the original author's identity, caption and media.
- Link directly to the original post.
- Correct database retrieval and feed projections.
- Implement real-time synchronization.
- Prevent duplicate reposts.
- Update engagement counters accurately.
- Support undoing reposts without deleting original content.
- Respect privacy, blocking, moderation and deletion rules.
- Eliminate the need for manual refreshing.

**Persistent Stories and Story Collections**

- Active Stories remain in the main Stories section for 24 hours.
- Saved Stories remain available in a dedicated profile Stories tab after expiration.
- Enable Save to Profile by default.
- Provide independent profile-saving and private-archive controls.
- Allow members to change saving preferences after publishing.
- Support named Story Collections.
- Support customizable collection covers.
- Allow adding and removing Stories from collections.
- Allow renaming and reordering collections.
- Allow hiding and removing individual saved Stories.
- Allow restoring eligible archived Stories to the profile.
- Provide private owner-only Story Archive management.
- Stories with both saving options disabled expire normally after 24 hours, subject to applicable moderation and retention requirements.
- Preserve original audience restrictions.
- Never automatically convert saved Stories into Community posts or Reels.

**Private Multiparty Group Video Calling**

- Use the existing Cloudflare Calls SFU infrastructure.
- Completely separate group video calls from Flex Live broadcasts.
- Secure room creation and server-side group membership authorization.
- Group conversation invitation cards and call notifications.
- Camera and microphone permissions.
- Multiparty audio and video track publishing and subscription.
- Participant synchronization.
- Joining, leaving, muting and active-speaker presentation.
- Proper call termination and room cleanup.
- Prevent unauthorized access.
- Preserve existing private-stream security and signing requirements.
- Verify actual calling functionality rather than relying solely on credential availability.

**Messaging and GIPHY**

- Preserve GIPHY across applicable Community, direct-message, group-chat, comment and live-chat experiences.
- Verify shared listing and post preview synchronization.
- Ensure shared content updates when edited, removed or made inaccessible.
- Preserve privacy and moderation requirements.

**Live Show Promotion Ranking**

- Implement approved paid, free and organic ranking.
- Paid promotions receive priority, followed by eligible free promotions and organic shows.
- Respect selected categories, filters and promotion expiration.
- Do not invent promotion products, prices or fees.
- Preserve Live Auction and Flex Live distinctions.

**Trending Marketplace**

- Include only eligible active promotions.
- Group promoted listings by seller.
- Display actual seller identities and direct listing links.
- Rank paid promotions before free promotions.
- Preserve expiration-based ordering within each promotion tier.
- Maintain accurate server-based promotion countdowns.
- Remove expired promotions from Trending without deleting original listings.
- Temporarily hide reserved listings.
- Restore eligible listings only when reservations are released while their original promotions remain active.
- No countdown resets, automatic renewals or organic fallback.

**Recently Sold**

- Require successful payment and confirmed delivery or receipt.
- Exclude cancelled, refunded, reversed and actively disputed transactions.
- Preserve buyer privacy and confidential payment information.
- Maintain newest-first ordering.
- Preserve the dedicated Recently Sold page.

**Automatic Vault Ownership**

Complete automatic ownership across all eligible purchase channels:

- Marketplace Buy Now.
- Marketplace accepted offers.
- Marketplace auctions.
- Live auctions.
- PB Hub.
- Eligible PB Bazaar purchases.

Additional requirements:

- Correctly handle multi-item orders and quantities.
- Prevent duplicate ownership records.
- Keep purchased items system-private while awaiting delivery.
- Prevent premature showcasing, resale or trading.
- Implement untracked delivery receipt confirmation.
- Implement local pickup receipt confirmation.
- Reconcile ownership based on actual possession and verified receipt.
- Preserve ownership and transaction history.
- Do not automatically restore seller ownership solely because a payment was refunded.
- Do not activate a new customer return policy.

**Vault Privacy and Discovery**

- Preserve master Vault visibility settings.
- Preserve individual item privacy exceptions.
- Maintain bulk visibility management.
- Keep confidential valuations and purchase prices private.
- Preserve grouped Public Vault discovery.
- Link directly to the exact member's Vault.
- Maintain compact automatic Community announcements.
- Display actual member avatars, usernames, thumbnails and remaining-item counts.
- Prevent duplicate announcements and unauthorized exposure of private items.

**Saved Center**

- Accurate saved-content previews.
- Direct navigation to original content.
- Current pricing and availability information.
- Support Marketplace listings, eligible retail items, posts, Reels and live shows.
- Preserve private bookmarks, product favorites and public reactions as distinct features.
- Maintain privacy and synchronization.

**Staff Authorization and Security**

- Remove obsolete shared Admin and Owner authorization codes.
- Eliminate obsolete shared-code backend access pathways.
- Preserve individual staff authentication.
- Preserve personal staff authorization codes.
- Preserve verified roles, permissions and cooldowns.
- Preserve recovery mechanisms and owner-authorized resets.
- Preserve audit history.
- Never weaken existing authentication or security requirements.

**Historical Order Reconciliation**

- PB-001000: Preserve without modification pending complete financial and fulfillment reconciliation.
- PB-001045: Preserve without modification pending complete financial reconciliation.
- PB-001005: Eligible for audited cancelled/failed status correction.
- PB-001015: Eligible for audited cancelled/failed status correction.
- PB-001069: Eligible for audited cancelled/failed status correction.

Before correcting eligible records, confirm zero captured payments, payouts, refunds and outstanding financial liabilities.

Preserve all original transaction records and audit history.

Do not issue refunds for payments that were never captured.

Isolate financial blockers so they do not interrupt unrelated work.

**Existing Commerce and Business Rules**

Preserve all previously approved policies, including:

- Marketplace selling methods and inventory locks.
- Fixed-price retail rules for PB Hub and PB Bazaar.
- PB Trade eligibility restrictions.
- Seller commission policies.
- Processing fee policies.
- Live-auction processing fee allocation.
- Seller payout tiers and release conditions.
- Shipping charges and combined-shipping rules.
- Carrier acceptance and delivery verification.
- Buyer and seller protection policies.
- Dispute handling and appeal procedures.
- Confidential financial information.
- Staff access restrictions.
- Tax liability accounting.
- Financial audit history.

Do not reinterpret, replace or silently modify established business policies.

**Previously Required Functional Verification**

Complete the previously approved verification associated with this consolidated project:

- Two-account counteroffer negotiation.
- Accepted-offer payment.
- Offer cancellation and expiration.
- Inventory restoration.
- Shared-message synchronization.
- Repost functionality.
- Persistent Stories and Story Collections.
- Private multiparty group calling.
- Applicable Vault ownership workflows.
- Desktop and mobile layout verification.
- Physical iOS and Android application verification where available.
- Safe test-account and test-data cleanup.

Distinguish actual physical-device testing from browser viewport simulations.

Report any verification that cannot be performed directly.

Do not process real customer charges during testing.

**Production Safeguards**

Keep the following disabled:

- Real seller sales.
- Company Protection Reserve.
- Rewards.

Preserve all existing financial, privacy and security safeguards.

Do not activate production payment functionality.

Do not publish without explicit authorization.

**Unified Project Execution Requirements**

This is one complete consolidated project.

- Do not divide the assignment into numbered stages, phases, batches or separate work orders.
- Do not focus exclusively on the latest clarification.
- Do not overlook previously approved requirements.
- Do not ask me to select individual requirements to complete next.
- Do not interrupt unrelated work because of isolated blockers.
- Prioritize visual and page layout improvements.
- Preserve previously completed functionality.
- Only request guidance for genuine technical, financial, security or production blockers.
- Do not report the entire project as completed while mandatory work remains outstanding.
- Provide an accurate consolidated completion report identifying implemented functionality, verified results, unresolved blockers and remaining verification.

Maintain this complete scope throughout implementation.