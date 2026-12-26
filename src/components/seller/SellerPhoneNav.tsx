/** Seller Hub navigation on phones: Overview, Orders, Listings, Live, Wallet and More. Fixed above the app's own bar. */
import { CountBadge } from "@/components/CountBadge";
import type { Count } from "@/lib/memberAttention";
import { LayoutDashboard, ListChecks, MoreHorizontal, Package, Radio, Wallet } from "lucide-react";

export type SellerPhoneTab = "overview" | "orders" | "listings" | "live" | "payouts" | "more";
const TABS: { k: SellerPhoneTab; label: string; icon: typeof Package }[] = [
  { k: "overview", label: "Overview", icon: LayoutDashboard }, { k: "orders", label: "Orders", icon: Package }, { k: "listings", label: "Listings", icon: ListChecks },
  { k: "live", label: "Live", icon: Radio }, { k: "payouts", label: "Wallet", icon: Wallet }, { k: "more", label: "More", icon: MoreHorizontal },
];
export function SellerPhoneNav({ active, ordersCount, onPick }: { active: SellerPhoneTab; ordersCount: Count; onPick: (t: SellerPhoneTab) => void }) {
  return (
    <nav data-testid="seller-phone-nav" aria-label="Seller Hub" className="sticky top-0 z-20 -mx-3 mb-3 border-b border-primary/30 bg-background/95 px-1 backdrop-blur lg:hidden">
      <ul className="grid grid-cols-6">
        {TABS.map((t) => { const Icon = t.icon; const on = active === t.k; return (
          <li key={t.k}><button type="button" data-inspection-safe aria-current={on ? "page" : undefined} onClick={() => onPick(t.k)} className={`relative flex min-h-12 w-full flex-col items-center justify-center gap-0.5 text-[10px] font-bold ${on ? "text-primary" : "text-muted-foreground"}`}>
            <Icon className="h-4 w-4" />{t.label}
            {t.k === "orders" && <CountBadge count={ordersCount} className="absolute right-1 top-1" />}
            {on && <span className="absolute inset-x-3 bottom-0 h-0.5 rounded bg-primary" />}
          </button></li>
        ); })}
      </ul>
    </nav>
  );
}
