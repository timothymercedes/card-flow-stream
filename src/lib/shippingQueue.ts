/** An order belongs in the seller's packing queue only when it is paid and still open. */
export function isPackableOrder(o: { payment_status: string | null; status: string | null; prep_status: string | null }): boolean {
  return o.payment_status === "paid" && o.status !== "cancelled" && o.prep_status !== "delivered";
}
