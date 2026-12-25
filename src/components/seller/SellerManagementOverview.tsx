import { tx, useTxLanguage } from '@/lib/phase2Text';
import { Link } from '@tanstack/react-router';
import { ArrowUpRight } from 'lucide-react';
import { SELLER_MANAGEMENT } from '@/lib/sellerManagement';
export function SellerManagementOverview() {
  useTxLanguage();
  return <div data-testid="seller-management-boxes" className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">{SELLER_MANAGEMENT.map((s) => <Link key={s.key} to="/store/manage/$section" params={{ section: s.key }} className="pb-panel group min-h-28 p-4 transition hover:border-primary/60"><div className="flex items-start justify-between gap-2"><h2 className="text-sm font-bold text-primary">{tx(s.title)}</h2><ArrowUpRight className="size-4 shrink-0 text-muted-foreground" /></div><p className="mt-2 text-xs leading-relaxed text-muted-foreground">{tx(s.note)}</p></Link>)}</div>;
}
