import { APPROVED_FEE_SCHEDULE as S, feePct, feeUsd } from "@/lib/approvedFeeSchedule";
import { createFileRoute } from "@tanstack/react-router";
import { LegalLayout } from "@/components/LegalLayout";
import { LegalAppealPolicy } from "@/components/LegalAppealPolicy";

export const Route = createFileRoute("/legal/buyer-terms")({
  head: () => ({ meta: [
      { title: "Buyer Terms — PullBid Live" },
      { name: "description", content: "Buyer obligations on PullBid Live: binding bids, payment, platform fees, sales tax, and dispute appeals." },
      { property: "og:title", content: "Buyer Terms — PullBid Live" },
      { property: "og:description", content: "Buyer obligations on PullBid Live: binding bids, payment, platform fees, sales tax, and dispute appeals." },
      { property: "og:type", content: "article" },
      { name: "twitter:card", content: "summary" },
    ] }),
  component: Buyer,
});

function Buyer() {
  return (
    <LegalLayout title="Buyer Terms" updated="December 1, 2026">
      <p>By bidding, buying, or entering a giveaway on PullBid Live — in any Marketplace department or live show — you agree to the following:</p>

      <h2>1. Binding Bids</h2>
      <ul>
        <li><strong>All bids are final and binding.</strong> Placing a bid is a legal commitment to purchase the item if you are the highest bidder when the auction ends.</li>
        <li>Winning a Buy-Now or Mystery Break slot is also a binding purchase.</li>
        <li>Bids cannot be retracted except in cases of clear seller misrepresentation, subject to Platform review.</li>
      </ul>

      <h2>2. Payment</h2>
      <ul>
        <li>You must complete payment for all won items within the cart payment window.</li>
        <li>Payment is processed via Stripe. By paying, you authorize the charge to your selected payment method.</li>
        <li>Failure to pay may result in items being relisted, account suspension, and forfeiture of related giveaway prizes.</li>
      </ul>

      <h2>Fees & Sales Tax</h2>
      <ul>
        <li><strong>Marketplace:</strong> buyers pay <strong>no platform fee</strong> on Marketplace purchases, whatever the order total.</li>
        <li><strong>Live shows:</strong> you pay <strong>no platform fee</strong>. If you pay with a US credit card you pay a card processing line of up to {feePct(S.cardProcessing.live.buyerMaxRate)} of the charge, shown before you pay; with any other card, or where you may not be asked to pay it, you pay no processing. The rule is the same for every payment in a show, and one combined payment for several wins carries the fixed processing amount once.</li>
        <li>Card processing fees charged by our payment provider are added at checkout where the buyer pays them.</li>
        <li>Applicable US sales tax is calculated for your delivery address (state, county, city and special districts) and collected by PullBid Live at checkout. For Local Pickup it is calculated for the pickup location. If tax cannot be calculated, the payment does not start.</li>
        <li>A 4% international processing fee applies when the buyer or seller is outside the USA.</li>
      </ul>

      <h2>3. No Chargeback Abuse</h2>
      <ul>
        <li>Chargebacks must only be filed for genuine unauthorized transactions.</li>
        <li>Filing a fraudulent chargeback (e.g. claiming "item not received" after delivery confirmation) is grounds for permanent ban and may be reported to your card issuer and authorities.</li>
        <li>Item-quality disputes must go through the in-app dispute system <em>before</em> any chargeback.</li>
      </ul>

      <h2>4. Shipping & Delivery</h2>
      <ul>
        <li>You are responsible for providing an accurate shipping address.</li>
        <li>Combined-shipping caps (where offered) apply per seller, per stream.</li>
      </ul>

      <h2>Disputes & Appeals</h2>
      <ul>
        <li>Open a dispute within 7 days of delivery, or within 30 days of purchase if the item never arrived, with photo and tracking evidence.</li>
      </ul>
      <LegalAppealPolicy />

      <h2>5. Conduct in Live Streams</h2>
      <ul>
        <li>Follow chat slow-mode and host rules.</li>
        <li>No spam, harassment, or attempts to disrupt auctions.</li>
        <li>Hosts and moderators may mute, timeout, or ban you from a stream.</li>
      </ul>
    </LegalLayout>
  );
}
