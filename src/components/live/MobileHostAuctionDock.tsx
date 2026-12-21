import type { ReactNode } from "react";
import { ChevronDown, Play, Settings, Square } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

/** Presentation only: the live room still owns every draft and auction action. */
export function HostSetupSurface({ mobile, open, onOpenChange, children }: {
  mobile: boolean; open: boolean; onOpenChange: (open: boolean) => void; children: ReactNode;
}) {
  if (!mobile) return <>{children}</>;
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="max-h-[80dvh] overflow-y-auto p-4">
      <DialogTitle>Item setup</DialogTitle>
      <DialogDescription>Prepare the next item. Your camera and chat keep running.</DialogDescription>
      {children}
      <button type="button" onClick={() => onOpenChange(false)} className="min-h-11 rounded-xl bg-primary font-bold text-primary-foreground">Done</button>
    </DialogContent>
  </Dialog>;
}

export function MobileHostAuctionDock({ round, price, active, item, shipping, remaining, startingPrice, onStartingPrice, onSetup, onStart, onFinish, onExtra }: {
  round: number; price: string; active: boolean; item: string; shipping: string; remaining: string;
  startingPrice: string; onStartingPrice: (value: string) => void;
  onSetup: () => void; onStart: () => void; onFinish: () => void; onExtra: () => void;
}) {
  return <section aria-label="Host auction controls" data-testid="mobile-host-dock" className="space-y-2 text-foreground">
    <div className="grid grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] overflow-hidden rounded-2xl border border-border bg-card">
      <div data-testid="mobile-bid-summary" className="min-w-0 space-y-1 border-r border-border p-3">
        <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">Bid #{round}</p>
        {active ? <p className="text-2xl font-extrabold tabular-nums text-primary">{price}</p> :
          <label className="flex items-center gap-1 text-2xl font-extrabold text-primary">
            <span>$</span><input aria-label="Starting bid" type="number" min="1" inputMode="decimal" value={startingPrice} onChange={(e) => onStartingPrice(e.target.value)} className="w-full min-w-0 rounded-md bg-transparent outline-hidden focus:ring-2 focus:ring-ring" />
          </label>}
        <p className="text-[10px] font-semibold text-muted-foreground">{active ? "Current bid" : "Starting bid"}</p>
      </div>
      <button type="button" onClick={onSetup} data-testid="mobile-item-setup" className="flex min-w-0 flex-col justify-center gap-1.5 p-3 text-left focus-visible:outline-2 focus-visible:outline-ring">
        <span className="flex items-center justify-between gap-1 text-[10px] font-bold uppercase tracking-widest text-muted-foreground">{active ? "Current item" : "Item setup"}<Settings className="h-4 w-4 shrink-0" /></span>
        <span className="truncate text-xs font-bold">{item || "Auto-named by price"}</span>
        <span className="flex items-center justify-between gap-1 text-[11px] text-muted-foreground"><span className="truncate">{shipping}</span><ChevronDown className="h-3 w-3 shrink-0" /></span>
        <span className="text-xs font-bold tabular-nums text-primary">{active ? `${remaining} left` : `${remaining} timer`}</span>
      </button>
    </div>
    <div data-testid="mobile-host-actions" className="grid grid-cols-2 gap-2">
      <button type="button" onClick={active ? onFinish : onStart} className={`flex min-h-12 min-w-0 items-center justify-center gap-1.5 rounded-xl px-2 text-sm font-extrabold ${active ? "bg-live text-live-foreground" : "bg-primary text-primary-foreground"}`}>
        {active ? <Square className="h-4 w-4 shrink-0" /> : <Play className="h-4 w-4 shrink-0" />}{active ? "End Auction" : "Start round"}
      </button>
      <button type="button" onClick={onExtra} className="flex min-h-12 min-w-0 items-center justify-center gap-1.5 rounded-xl bg-secondary px-2 text-sm font-bold text-secondary-foreground"><Settings className="h-4 w-4 shrink-0" />More options</button>
    </div>
  </section>;
}