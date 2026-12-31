import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { getSellerPayableFn, requestPayoutFn } from "@/lib/payouts.functions";
import { getMyPayoutDestination } from "@/lib/stripe-connect.functions";
import { payoutDestinationLabel } from "@/lib/payoutDestination";
import { getWithdrawalQuoteFn } from "@/lib/withdrawalFee.functions";
import { feeDisclosure, WITHDRAWAL_FEE_POLICIES } from "@/lib/withdrawalFee";
import { isUnansweredFailure, settleWithdrawalKey, withdrawalRetryKey } from "@/lib/withdrawalKey";
import { memberErrorText, tx } from "@/lib/phase2Text";
import { refuseSellerInspectionWrite, useOwnerSellerInspection } from "@/lib/ownerSellerPreview";

export type WithdrawalState = { requestsEnabled: boolean; inFlight: boolean; frozen: boolean; payableCents: number; owedCents: number };
type Payable = Awaited<ReturnType<typeof getSellerPayableFn>>;

/**
 * The one way a seller asks for a withdrawal. Sales & Wallet and the Seller Hub wallet card both call it,
 * so the checks, the retry key and the server decide the same thing wherever the button is pressed.
 */
export function useWithdrawalRequest(onDone?: (fresh: Payable | null) => void | Promise<void>) {
  const inspection = useOwnerSellerInspection();
  const getPayable = useServerFn(getSellerPayableFn);
  const requestPayoutCall = useServerFn(requestPayoutFn);
  const readDestination = useServerFn(getMyPayoutDestination);
  const readQuote = useServerFn(getWithdrawalQuoteFn);
  const [submitting, setSubmitting] = useState(false);

  async function request(state: WithdrawalState) {
    refuseSellerInspectionWrite(inspection);
    if (!state.requestsEnabled) { toast.error(tx("Seller withdrawals are disabled here. No payout was requested.")); return; }
    if (state.inFlight) { toast.error(tx("A payout is already in progress.")); return; }
    if (state.frozen) { toast.error(tx("Account is frozen. Contact support.")); return; }
    if (state.payableCents <= 0) { toast.error(tx("No earnings are available to withdraw yet.")); return; }
    if (state.owedCents > 0 && !confirm(tx("{{amount}} owed will be deducted before release. Continue?", { amount: `$${(state.owedCents / 100).toFixed(2)}` }))) return;
    setSubmitting(true);
    let fresh: Payable | null = null;
    try {
      fresh = await getPayable({});
      const cents = Number((fresh as { payable_cents?: number }).payable_cents ?? 0);
      if (cents <= 0 || !(fresh as { requests_enabled?: boolean }).requests_enabled) { toast.error(tx("No earnings are available to withdraw here.")); return; }
      // Nothing is requested until the seller has seen the exact amount and where it goes, and said yes.
      const amount = `$${(cents / 100).toFixed(2)}`;
      const dest = await readDestination().catch(() => ({ state: "unavailable" as const }));
      if (dest.state === "none" || (dest.state === "ok" && !dest.kind)) { toast.error(tx("Add a bank account or debit card in Bank & Stripe Express before withdrawing. Nothing was requested.")); return; }
      const where = dest.state === "ok" ? payoutDestinationLabel(dest) : null;
      // A withdrawal fee is disclosed here only when a fee policy is in force (none is): the server works out the fee and
      // the deposit, and with no fee the wording below is exactly today's.
      const quoted = await readQuote({ data: { amountCents: cents, method: "standard" } }).catch(() => null);
      if (quoted && !quoted.ok) {
        toast.error(quoted.reason === "owner_exception_required" ? tx("This withdrawal needs an Owner-approved exception before any fee can apply. Nothing was requested.") : tx("The withdrawal details could not be confirmed. Nothing was requested."));
        return;
      }
      const fee = quoted?.ok ? feeDisclosure(quoted.quote, WITHDRAWAL_FEE_POLICIES.find((p) => p.version === quoted.quote.policyVersion) ?? null) : null;
      if (fee && !where) { toast.error(tx("Your payout destination could not be shown, so the withdrawal fee could not be confirmed. Nothing was requested.")); return; }
      const baseQuestion = fee && where
        ? tx("Withdraw {{amount}} to {{destination}}? Withdrawal fee: {{fee}}. You receive {{net}}. It is sent as a standard bank payout. No fee is kept if the payout fails or is returned. Nothing is sent if you cancel.", { amount, destination: where, fee: fee.fee, net: fee.net })
        : where
        ? tx("Withdraw {{amount}} to {{destination}}? It is sent as a standard bank payout. Nothing is sent if you cancel.", { amount, destination: where })
        : tx("Withdraw {{amount}} to the payout destination saved in Bank & Stripe Express? Its details could not be shown right now. Nothing is sent if you cancel.", { amount });
      // The rate and, just under a threshold, what the next rate would cost: shown before the seller confirms.
      // (Dormant while no fee is in force; the note still needs its six translations before a fee is switched on.)
      const rateLine = fee?.rate ? ` (${fee.rate})${fee.note ? ` ${fee.note}` : ""}` : "";
      const question = baseQuestion + rateLine;
      if (!confirm(question)) { toast(tx("Nothing was requested.")); return; }
      try { await requestPayoutCall({ data: { amountCents: cents, requestKey: withdrawalRetryKey(cents) } }); settleWithdrawalKey(cents); }
      catch (err) { if (!isUnansweredFailure(err)) settleWithdrawalKey(cents); throw err; }
      toast.success(tx("Withdrawal of {{amount}} requested. Bank status appears in payout history.", { amount: `$${(cents / 100).toFixed(2)}` }));
    } catch (e) {
      toast.error(memberErrorText(e, "Could not start payout"));
    } finally {
      setSubmitting(false);
      await onDone?.(fresh);
    }
  }
  return { submitting, request };
}
