import { tx, useTxLanguage, memberErrorText } from "@/lib/phase2Text";
import { useEffect, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { Loader2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { ORDER_MEMBER_COLUMNS, attachOrderAddresses } from '@/lib/orderAddresses';
import { attachSellerCommission } from '@/lib/sellerLedger';
import { SellerEarningsHub } from './SellerEarningsHub';
import { SellerBankControls } from './SellerBankControls';
import { PayoutBreakdown } from './PayoutBreakdown';
import { Button } from '@/components/ui/button';

/** One financial dashboard shared by Seller Hub → Sales & Wallet and the /payouts shortcut. */
export function UnifiedFinancialCenter({ orders: suppliedOrders, initialTab, focusPayoutId }: { orders?: any[]; initialTab?: "financials" | "history"; focusPayoutId?: string | null }) {
  useTxLanguage();
  const { user } = useAuth();
  const [orders, setOrders] = useState<any[]>(suppliedOrders ?? []);
  const [loading, setLoading] = useState(!suppliedOrders);
  const [error, setError] = useState('');
  useEffect(() => { if (suppliedOrders) setOrders(suppliedOrders); }, [suppliedOrders]);
  useEffect(() => {
    if (suppliedOrders || !user) return;
    let live = true; setLoading(true); setError('');
    void (async () => {
      const result = await supabase.from('orders').select(ORDER_MEMBER_COLUMNS as '*').eq('seller_id', user.id).order('created_at', { ascending: false });
      if (!live) return;
      if (result.error) { setError('Your financial ledger could not be loaded.'); setLoading(false); return; }
      const addressed = await attachOrderAddresses(supabase, (result.data ?? []) as any[], { id: user.id });
      const rows = await attachSellerCommission(supabase, addressed, user.id);
      if (live) { setOrders(rows); setLoading(false); }
    })();
    return () => { live = false; };
  }, [user?.id, suppliedOrders]);
  return <div className="space-y-5">
    <section aria-labelledby="sales-wallet-title"><div className="mb-3"><h2 id="sales-wallet-title" className="text-xl font-black text-primary">{tx("Sales & Wallet")}</h2><p className="mt-1 text-sm text-muted-foreground">{tx("One ledger for gross sales, commission, actual processing, net earnings, availability, holds and payout history. Unknown figures remain unavailable rather than being presented as zero.")}</p></div>{loading ? <div className="flex justify-center p-10" role="status"><Loader2 className="animate-spin" /><span className="sr-only">{tx("Loading financial ledger")}</span></div> : error ? <p role="alert" className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm">{memberErrorText(error)}</p> : <SellerEarningsHub orders={orders} focusPayoutId={focusPayoutId} {...(initialTab ? { initialTab } : {})} />}</section>
    <SellerBankControls />
    <section aria-labelledby="financial-records-title" className="space-y-3"><div><h2 id="financial-records-title" className="text-lg font-bold">{tx("Statements, reserves & tax records")}</h2><p className="text-sm text-muted-foreground">{tx("Export itemized transactions above, review recovery obligations, and manage auxiliary wallet and tax records without creating another seller balance.")}</p></div><div className="flex flex-wrap gap-2"><Button variant="outline" asChild><Link to="/compensation-wallet">{tx("Compensation wallet")}</Link></Button><Button variant="outline" asChild><Link to="/seller/debts">{tx("Debts & recovery")}</Link></Button><Button variant="outline" asChild><Link to="/seller/tax-form">{tx("Tax center")}</Link></Button></div><PayoutBreakdown /></section>
  </div>;
}
