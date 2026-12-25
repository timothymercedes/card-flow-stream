import { Button } from "@/components/ui/button";
import { tx } from "@/lib/phase2Text";

/** Shown in place of a card form that could not be loaded, on every payment screen, so none is ever left blank. */
export function PaymentFormProblem({ onRetry, message = "The payment form could not be loaded. Check your connection and try again." }: { onRetry: () => void; message?: string }) {
  return <div role="alert" data-testid="payment-form-problem" className="space-y-3 rounded-lg border border-destructive/40 bg-destructive/10 p-3">
    <p className="text-sm font-semibold text-destructive">{tx(message)}</p>
    <p className="text-xs text-muted-foreground">{tx("Nothing was charged.")}</p>
    <Button variant="outline" size="sm" onClick={onRetry}>{tx("Try again")}</Button>
  </div>;
}
