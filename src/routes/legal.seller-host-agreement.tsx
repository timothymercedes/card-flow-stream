import { APPROVED_FEE_SCHEDULE as S, feePct, feeUsd } from "@/lib/approvedFeeSchedule";
import { createFileRoute } from "@tanstack/react-router";
import { LegalLayout } from "@/components/LegalLayout";
import { LegalAppealPolicy } from "@/components/LegalAppealPolicy";

export const Route = createFileRoute("/legal/seller-host-agreement")({
  head: () => ({
    meta: [
      { title: "Seller & Live Host Agreement — PullBid Live" },
      { name: "description", content: "Required agreement for sellers and livestream hosts on PullBid Live: shipping, live fees, payouts, and dispute appeals." },
      { property: "og:title", content: "Seller & Live Host Agreement — PullBid Live" },
      { property: "og:description", content: "Required agreement for sellers and livestream hosts on PullBid Live: shipping, live fees, payouts, and dispute appeals." },
      { property: "og:type", content: "article" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SellerHostAgreement,
});

function SellerHostAgreement() {
  return (
    <LegalLayout title="Seller & Live Host Agreement" updated="December 1, 2026">
      <p>
        This agreement is in addition to the Terms of Service and Community Guidelines.
        You must accept this agreement before you can sell, receive payouts, go live, run auctions,
        host Flex Live, or co-host any livestream.
      </p>

      <h2>1. Verification</h2>
      <ul>
        <li>Sellers and live hosts must complete: email verification, phone verification, and selfie/profile verification.</li>
        <li>Optional: link a public store or social account.</li>
        <li>An admin must approve your account before you gain access to seller / live tools.</li>
        <li>Approved sellers will not be re-prompted unless: heavy reports, suspicious activity, payout/fraud issue, or admin manually flags the account.</li>
      </ul>

      <h2>2. Shipping Responsibilities</h2>
      <ul>
        <li>Ship paid orders within <strong>3 business days</strong> of payment. Live show wins follow the same window.</li>
        <li>Sellers are reminded before the deadline. An order still unshipped <strong>24 hours after the deadline</strong> is marked late. An order still unshipped <strong>72 hours after the deadline</strong> is cancelled automatically and the buyer is entitled to a full refund.</li>
        <li>Provide tracking within 24 hours of shipment.</li>
        <li>Use packaging appropriate for the item (for example a toploader or sleeve for trading cards, and padded or rigid packaging for fragile or high-value goods).</li>
        <li>Honor combined-shipping caps for buyers winning multiple items in the same stream.</li>
      </ul>

      <h2>3. Prohibited Items & Counterfeits</h2>
      <ul>
        <li>No counterfeit, reproduction, proxy, or knowingly altered items.</li>
        <li>No illegal goods, weapons, drugs, recalled items, or items that violate IP/trademark.</li>
        <li>Violations result in immediate permanent ban, payout freeze, and possible reporting to authorities.</li>
      </ul>

      <h2>4. Scam & Fraud Policy</h2>
      <ul>
        <li>No shill bidding, fake bidders, collusion, or misleading auctions.</li>
        <li>No misrepresenting condition, authenticity, or contents of breaks/mystery items.</li>
        <li>Fraudulent activity = permanent ban and payout forfeiture toward refunds.</li>
      </ul>

      <h2>5. Livestream Conduct</h2>
      <p>You are responsible for everything that happens on your stream, including the behavior of co-hosts and moderators. Prohibited on-stream:</p>
      <ul>
        <li>Nudity, sexual or exploitative content, inappropriate exposure</li>
        <li>Harassment, bullying, hate speech, threats</li>
        <li>Scam pitches or off-platform payment requests</li>
        <li>Dangerous, illegal, or self-harm content</li>
      </ul>

      <h2>6. AI Moderation & Recording Disclosure</h2>
      <ul>
        <li>Livestreams may be <strong>AI-moderated</strong> in real time.</li>
        <li>Livestreams may be <strong>recorded</strong> for safety, dispute, and moderation review.</li>
        <li>Admins and moderators may review flagged streams and chats.</li>
      </ul>

      <h2>7. Payouts, Chargebacks & Disputes</h2>
      <ul>
        <li><strong>Live buyer fees:</strong> buyers pay no platform fee in live shows. A buyer paying with a US credit card pays a card processing line of up to {feePct(S.cardProcessing.live.buyerMaxRate)} of the charge, shown before payment; on any other card, or where a buyer may not be asked to pay it, you pay card processing. The rule is the same for every payment in a show, and one combined payment for several wins carries the fixed processing amount once.</li>
        <li><strong>Commission:</strong> {feePct(S.commission.baseRate)} on the first {feeUsd(S.commission.weeklyTierCents)} you sell in a week and {feePct(S.commission.upperRate)} above {feeUsd(S.commission.weeklyTierCents)} (week starts Monday 12:00 am Eastern Time).</li>
        <li><strong>Payouts:</strong> 100% of each delivered order's eligible net earnings is available after its release time. A temporary reduction to 30% or 10% applies only for documented excessive refunds, disputes, late shipments or fraud indicators; you are told the reason, can appeal, and the full share returns automatically. See the Seller Agreement for release timing and details.</li>
        <li>Payouts are sent through your connected payout account.</li>
        <li>Payouts may be held during open disputes, chargebacks, or suspected fraud.</li>
        <li>You must respond to dispute requests promptly. Refunds for valid disputes must be processed without delay.</li>
        <li>Excessive chargeback rates may result in suspension.</li>
      </ul>

      <h2>Dispute Appeals</h2>
      <LegalAppealPolicy />

      <h2>8. Moderation, Suspension & Termination</h2>
      <ul>
        <li>The platform may at its sole discretion: end a live stream, suspend seller access, hold payouts, or permanently ban an account.</li>
        <li>Reasons include: violations of this agreement, the Terms of Service, or the Community Guidelines.</li>
      </ul>

      <h2>9. Re-Acceptance</h2>
      <p>
        If this agreement is updated, you will be required to re-accept before continuing to use seller or live features.
        Admins may also force re-acceptance after a serious violation or compliance review.
      </p>

      <h2>10. Acknowledgement</h2>
      <p>By accepting, you confirm you understand and will follow this agreement, the Terms of Service, and the Community Guidelines.</p>
    </LegalLayout>
  );
}
