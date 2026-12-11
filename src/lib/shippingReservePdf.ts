// Builds the Shipping Reserve PDF report from the same figures the screen shows. Loaded only when the Owner asks for it.
import { entryStatus, reserveIndicators, reserveMoney as m, reserveProof, sellerOwesCents, type ReserveEntry, type ReservePosition } from "./shippingReserve";

export async function buildShippingReservePdf(input: { entries: ReserveEntry[]; position: ReservePosition; rangeLabel: string; generatedAt: Date; complete: boolean }): Promise<Blob> {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "letter" });
  const k = reserveIndicators(input.entries, input.position), proof = reserveProof(input.entries, input.position);
  const gold: [number, number, number] = [201, 162, 39], ink: [number, number, number] = [17, 17, 17];
  doc.setFillColor(...ink); doc.rect(0, 0, doc.internal.pageSize.getWidth(), 64, "F");
  doc.setTextColor(...gold); doc.setFont("helvetica", "bold"); doc.setFontSize(18); doc.text("PullBid Live — Shipping Reserve report", 40, 30);
  doc.setTextColor(230, 230, 230); doc.setFont("helvetica", "normal"); doc.setFontSize(10);
  doc.text(`${input.rangeLabel} · generated ${input.generatedAt.toISOString().slice(0, 16).replace("T", " ")} UTC · Owner only${input.complete ? "" : " · most recent records only"}`, 40, 48);
  autoTable(doc, {
    startY: 80, theme: "grid", styles: { fontSize: 9, cellPadding: 4 }, headStyles: { fillColor: ink, textColor: gold }, columnStyles: { 1: { halign: "right" }, 3: { halign: "right" } },
    head: [["For the period", "Amount", "As of today", "Amount"]],
    body: [
      ["1. Total shipping collected", m(k.collectedCents), "4. Shipping Reserve balance", m(k.balanceCents)],
      ["2. Actual shipping expenses (labels)", m(-k.expensesCents), "5. Available for Owner withdrawal", m(k.availableCents)],
      ["3. Gross shipping surplus", m(k.surplusCents), "12. Total Owner withdrawals", m(k.withdrawnCents)],
      ["6. Pending reconciliation", m(k.pendingCents), "Withdrawals in progress", m(k.withdrawalsPendingCents)],
      ["7. Outstanding seller shortfalls (receivable)", m(k.outstandingSellerCents), "On hold (disputes, chargebacks)", m(input.position.onHoldCents)],
      ["8. Recovered seller shortfalls (repay labels, not profit)", m(k.recoveredCents), "Label money still out", m(input.position.outstandingCents)],
      ["9. Disputed shortfalls", m(k.disputedCents), "Held from sellers (their money)", m(input.position.sellerHoldsCents)],
      ["10. Excessive deduction corrections", m(k.correctionsCents), "Due back to sellers", m(input.position.sellerCreditsCents)],
      ["11. Carrier adjustments", m(k.carrierAdjustmentsCents), "Accounting check", proof.balanced ? "Balanced" : "Needs a re-check"],
    ],
  });
  autoTable(doc, {
    startY: ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 300) + 18, theme: "striped", styles: { fontSize: 7.5, cellPadding: 3 }, headStyles: { fillColor: ink, textColor: gold },
    columnStyles: { 5: { halign: "right" }, 6: { halign: "right" }, 7: { halign: "right" }, 8: { halign: "right" }, 9: { halign: "right" }, 10: { halign: "right" } },
    head: [["Date", "Order", "Seller", "Carrier", "Status", "Collected", "Label cost", "Surplus", "Seller owes", "Recovered", "Returned"]],
    body: input.entries.map((e) => [e.firstLabelAt.slice(0, 10), e.orderNumber ?? e.orderId.slice(0, 8), e.sellerName ?? e.sellerId.slice(0, 8), e.carriers ?? "", entryStatus(e),
      m(e.collectedCents), m(e.labelCostCents), m(Math.max(e.earnedCents, 0)), m(sellerOwesCents(e)), m(e.recoveredCents), m(e.returnedCents)]),
  });
  return doc.output("blob");
}
