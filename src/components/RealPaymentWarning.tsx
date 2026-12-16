import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { TriangleAlert } from "lucide-react";
import { getRealPaymentNotice } from "@/lib/productionTesting.functions";
import { REAL_PAYMENT_WARNING } from "@/lib/productionTesting";

/**
 * Shown before a restricted production test checkout: this purchase charges real money. The server decides whether it
 * applies (real payment mode, production testing on, buyer and seller both authorized); test checkouts never show it.
 */
export function RealPaymentWarning({ sellerId, viewerId, live }: { sellerId: string; viewerId: string | undefined; live: boolean }) {
  const ask = useServerFn(getRealPaymentNotice);
  const q = useQuery({ queryKey: ["real-payment-notice", viewerId, sellerId], queryFn: () => ask({ data: { sellerId } }), enabled: live && !!viewerId && /^[0-9a-f-]{36}$/i.test(sellerId), staleTime: 60_000, retry: false });
  if (!q.data?.real) return null;
  const money = (c: number) => `$${(c / 100).toFixed(2)}`;
  return (
    <div role="alert" data-testid="real-payment-warning" className="grid grid-cols-[auto_minmax(0,1fr)] gap-3 border-y-2 border-destructive bg-destructive/15 p-4 text-sm">
      <TriangleAlert className="h-6 w-6 shrink-0 text-destructive" aria-hidden />
      <div className="min-w-0">
        <p className="text-base font-black uppercase tracking-wide text-destructive">{REAL_PAYMENT_WARNING}</p>
        <p className="mt-1">Authorized production test, not a sandbox payment. Your card is charged and the order, tax, shipping and seller balance are recorded as real. Limits: {money(q.data.maxMerchCents)} merchandise, {money(q.data.maxTotalCents)} per checkout with shipping and tax, {money(q.data.dailyCents)} per tester per day.</p>
      </div>
    </div>
  );
}
