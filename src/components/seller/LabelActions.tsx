/**
 * Print and Download for a label that already exists on the member's own order (tracked label or envelope postage)
 * or on their own side of a PB Trade.
 * Both fetch the original carrier file through this site, so they work where a browser blocks the carrier's file
 * store, and neither can buy postage.
 */
import { useState } from "react";
import { Download, Printer } from "lucide-react";
import { downloadLabel, openLabel } from "@/lib/labelFile";
import { tx, useTxLanguage } from "@/lib/phase2Text";

export function LabelActions({ orderId, tradeId, compact = false }: { orderId?: string; tradeId?: string; compact?: boolean }) {
  const id = tradeId ?? orderId ?? "";
  const of = tradeId ? "trade" as const : "order" as const;
  useTxLanguage();
  const [busy, setBusy] = useState<"print" | "download" | null>(null);
  const [note, setNote] = useState<{ bad: boolean; text: string } | null>(null);
  const run = async (kind: "print" | "download") => {
    if (busy) return;
    setBusy(kind); setNote(null);
    // Called straight from the tap, so the new tab is not treated as a pop-up.
    const r = await (kind === "print" ? openLabel(id, of) : downloadLabel(id, of)).catch(() => ({ ok: false as const, error: tx("Please try again.") }));
    setBusy(null);
    if (!r.ok) setNote({ bad: true, text: r.error });
    else if (r.shared) setNote({ bad: false, text: tx("Choose Print or Save in the menu that opened.") });
    else if (kind === "print" && r.embedded) setNote({ bad: false, text: tx("This preview window cannot display a label, so it was sent to your downloads instead. To print it directly, open the site in its own tab.") });
    else if (kind === "print" && r.saved) setNote({ bad: false, text: tx("Your browser did not open a new tab, so the label was saved to this device instead.") });
    else if (kind === "download") setNote({ bad: false, text: tx("Label saved to this device.") });
  };
  const size = compact ? "min-h-9 px-2 text-[11px]" : "min-h-11 px-3 text-sm";
  return (
    <div data-testid="label-actions" className="space-y-1">
      <div className="flex flex-col gap-2 sm:flex-row">
        <button type="button" data-testid="print-label" disabled={!!busy} onClick={() => void run("print")} className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-primary font-bold text-primary-foreground disabled:opacity-60 ${size}`}>
          <Printer className="h-4 w-4" /> {busy === "print" ? tx("Opening the label…") : tx("Print label")}
        </button>
        <button type="button" data-testid="download-label" disabled={!!busy} onClick={() => void run("download")} className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-border font-bold hover:bg-muted disabled:opacity-60 ${size}`}>
          <Download className="h-4 w-4" /> {busy === "download" ? tx("Opening the label…") : tx("Download label")}
        </button>
      </div>
      {note && <p data-testid="label-actions-note" role={note.bad ? "alert" : "status"} className={`text-[11px] font-semibold leading-snug ${note.bad ? "text-destructive" : "text-muted-foreground"}`}>{note.text}</p>}
    </div>
  );
}
