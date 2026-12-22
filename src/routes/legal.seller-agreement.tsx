import { APPROVED_FEE_SCHEDULE as S, feePct, feeUsd, sellingFeeTerms } from "@/lib/approvedFeeSchedule";
import { createFileRoute, Link } from "@tanstack/react-router";
import { LegalLayout } from "@/components/LegalLayout";
import { LegalAppealPolicy } from "@/components/LegalAppealPolicy";

export const Route = createFileRoute("/legal/seller-agreement")({
  head: () => ({ meta: [
      { title: "Seller Agreement — PullBid Live" },
      { name: "description", content: "Seller obligations on PullBid Live: shipping deadlines, accurate listings, commission, payout levels, and dispute appeals." },
      { property: "og:title", content: "Seller Agreement — PullBid Live" },
      { property: "og:description", content: "Seller obligations on PullBid Live: shipping deadlines, accurate listings, commission, payout levels, and dispute appeals." },
      { property: "og:type", content: "article" },
      { name: "twitter:card", content: "summary" },
    ] }),
  component: Seller,
});

function Seller() {
  return (
    <LegalLayout title="Seller Agreement" updated="December 1, 2026">
      <p>This Seller Agreement applies to every approved seller on PullBid Live, in every Marketplace department and in live shows. By being approved as a seller, you agree to the following in addition to the general Terms of Service.</p>

      <h2>1. Shipping Obligations</h2>
      <ul>
        <li>Ship paid orders within <strong>3 business days</strong> of payment. This applies to Marketplace orders and live show wins alike.</li>
        <li>Sellers are reminded before the deadline. An order still unshipped <strong>24 hours after the deadline</strong> is marked late. An order still unshipped <strong>72 hours after the deadline</strong> is cancelled automatically and the buyer is entitled to a full refund.</li>
        <li>Provide a valid tracking number through the order page within 24 hours of shipment.</li>
        <li>Use packaging appropriate for the item (for example a toploader or sleeve for trading cards, and padded or rigid packaging for fragile or high-value goods).</li>
        <li>Combined-shipping caps must be honored when buyers win multiple items in the same stream.</li>
      </ul>

      <h2>2. Listing Accuracy</h2>
      <ul>
        <li>All listings must accurately describe the item: title, brand or set, model or card number where relevant, and condition (general goods: New, Like new, Good, Fair, For parts; trading cards: NM, LP, MP, Damaged).</li>
        <li>Provide 2 to 10 real photos of the actual item (front and back for trading cards), well-lit, and unedited beyond cropping/brightness. AI-generated images are not allowed on listings or live-show items.</li>
        <li>Disclose any flaws, alterations, or restoration.</li>
        <li>AI-assisted identification does not transfer responsibility — you are accountable for what you list.</li>
      </ul>

      <h2>3. No Counterfeits or Fakes</h2>
      <ul>
        <li>Selling counterfeit, reproduction, proxy, or knowingly altered items is strictly prohibited.</li>
        <li>Violation results in immediate permanent ban, payout freeze, and potential reporting to authorities.</li>
      </ul>

      <h2>4. Order Fulfillment</h2>
      <ul>
        <li>You are responsible for fulfilling every paid order. Cancelling without buyer agreement may incur penalties.</li>
        <li>If an item is lost or damaged in transit, you must work with the buyer to resolve (refund or replacement).</li>
        <li>Refunds for valid disputes must be processed promptly.</li>
      </ul>

      <h2>5. Live Stream Conduct</h2>
      <ul>
        <li>Run auctions fairly. No shill bidding, fake bidders, or collusion.</li>
        <li>Honor stated giveaway rules and announced winners.</li>
        <li>Maintain a respectful environment in chat. You are responsible for your moderators.</li>
      </ul>

      <h2>6. Fees & Payouts</h2>
      <ul>
        <li><strong>Selling fee:</strong> {sellingFeeTerms("you")}</li>
        <li><strong>First-time seller offer:</strong> where PullBid Live has approved your promotional enrollment, the selling fee is {feePct(S.firstTimeSeller.rate)} for {S.firstTimeSeller.days} days or {feeUsd(S.firstTimeSeller.capCents)} in delivered sales, whichever comes first, under the <Link to="/promotions/seller-launch">Seller Launch Offer terms</Link>. A seller enrolled before a change to the offer keeps the rate they were given. When the offer and a seller tier both apply, the lower rate is charged.</li>
        <li><strong>Card processing in live shows:</strong> a buyer paying with a US credit card pays a card processing line of up to {feePct(S.cardProcessing.live.buyerMaxRate)} of the charge, shown before payment; on any other card, or where a buyer may not be asked to pay it, you pay card processing. The rule is the same for every payment in a show, and one combined payment for several wins carries the fixed processing amount once. Buyers pay no platform fee in live shows. On Marketplace the buyer pays card processing.</li>
        <li><strong>Payouts:</strong> you can withdraw <strong>100%</strong> of your eligible net earnings from an order once its release time below has passed, whatever your experience or sales volume. There are no payout levels and no permanent reserve.</li>
        <li><strong>Temporary reductions:</strong> the share you can withdraw may be reduced temporarily to <strong>30%</strong> or <strong>10%</strong> only while your account shows documented excessive refunds, disputes or late shipments over the last 90 days, or fraud indicators such as shipping labels the carrier never scanned or repeated shipping insurance claims. Refunds, disputes and delays outside your control are not counted, for example a package the carrier lost, a dispute decided in your favour, or an order our team confirms was not your fault. You are notified of the reduction, the reason and what must improve, and you can appeal at any time under <Link to="/appeals">Appeals</Link>, where a person reviews it. If your appeal is approved, the same reduction is not applied again for 30 days; during that time our team may end this protection early only after a documented review of a serious new incident that happened after the approval, and you are notified and can appeal again. Your full share returns automatically as soon as the reasons no longer apply, and the rest of each order's earnings becomes available then. No reduction is arbitrary or permanent; each one is recorded and overseen by PullBid Live's Owner.</li>
        <li><strong>Release timing:</strong> earnings for a tracked order release 4 hours after the carrier confirms delivery. For an untracked envelope order under $20, they release when the buyer confirms receipt or 14 days after you mark it mailed with no problem reported, whichever comes first.</li>
        <li>Earnings do not release while a dispute, fraud review, chargeback, refund, or staff hold is open.</li>
        <li><strong>Shipping accuracy:</strong> you are responsible for the shipping you choose and for the accuracy of the package size, weight, shipping method and contents. If a shipping label costs more than the buyer paid because of the shipping you selected (including free or discounted shipping), inaccurate package information, added items, or contents that differ from the order, you cover the difference. Example: shipping is estimated at $0.80 for one card, extra cards raise the label to $2.00, and you owe $1.20.</li>
        <li>PullBid Live covers a label difference only when it is verified to be caused by PullBid Live's own shipping calculation, software or carrier connection, and you gave accurate information and shipped the correct package. Carrier adjustments are reviewed before anyone is held responsible. You are told the amount and the reason for every shipping charge against your account and can dispute it; a disputed amount is not deducted while it is under review.</li>
        <li>When the buyer's shipping payment is more than the label costs, the difference is kept by PullBid Live.</li>
        <li>Payouts are sent to your connected Stripe account.</li>
      </ul>

      <h2>Dispute Appeals</h2>
      <LegalAppealPolicy />

      <h2>7. Suspension & Removal</h2>
      <ul>
        <li>The Platform may, at its sole discretion, suspend or permanently remove sellers for violations including but not limited to: late shipments, fakes, inaccurate listings, fraudulent auction conduct, chargeback rates above threshold, or harassment.</li>
        <li>Removed sellers forfeit pending payouts only where required to satisfy buyer refunds and chargebacks.</li>
      </ul>

      <h2>8. Tax & Legal Compliance</h2>
      <p>PullBid Live calculates and collects applicable US sales tax from buyers at checkout; it is not part of your earnings. You remain responsible for reporting your income from sales on the Platform and for any other taxes that apply to you, including VAT or taxes outside the United States.</p>
    </LegalLayout>
  );
}
