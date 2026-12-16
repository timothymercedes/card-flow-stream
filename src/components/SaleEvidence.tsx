import { useAuth } from '@/hooks/useAuth';
import { StorageImage, StorageVideo } from '@/components/StorageMedia';
import { useEffect, useRef, useState } from "react";
import { ShieldCheck, Play, ImageOff } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { SOURCE_LABEL, isManualSource, recorded, type CaptureSource } from "@/lib/saleEvidence";
import { fetchEvidenceBlob } from "@/lib/saleEvidenceCapture";
import type { EvidenceItem, OrderEvidence } from "@/lib/saleEvidence.functions";

/** Loads private evidence with the viewer's own sign-in and frees it when the view closes. */
function useEvidenceUrl(id: string | null, active: boolean) {
  const {user}=useAuth();
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setUrl(null);
    if (!id || !active) return;
    let made: string | null = null; let alive = true;
    setFailed(false);
    fetchEvidenceBlob(id).then((b) => { if (!alive) return; if (!b) return setFailed(true); made = URL.createObjectURL(b); setUrl(made); });
    return () => { alive = false; if (made) URL.revokeObjectURL(made); setUrl(null); };
  }, [id, active, user?.id]);
  return { url, failed };
}

const label = (s: string) => SOURCE_LABEL[s as CaptureSource] ?? "Live capture";
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : "");
export const bestPhoto = (e: OrderEvidence | undefined): EvidenceItem | null => {
  const photos = (e?.items ?? []).filter((i) => i.kind === "photo" && i.status === "verified");
  return photos.find((p) => isManualSource(p.source)) ?? photos[0] ?? null;
};

export function EvidencePhoto({ item, className, alt }: { item: EvidenceItem; className?: string; alt: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const io = new IntersectionObserver((entries) => { if (entries.some((x) => x.isIntersecting)) { setNear(true); io.disconnect(); } }, { rootMargin: "300px" });
    io.observe(el); return () => io.disconnect();
  }, []);
  const { url, failed } = useEvidenceUrl(item.id, near);
  return (
    <div ref={ref} className={`overflow-hidden rounded-lg bg-muted ${className ?? "h-16 w-16"}`}>
      {url ? <StorageImage src={url} alt={alt} className="h-full w-full object-cover" /> : failed ? <div className="flex h-full w-full items-center justify-center text-muted-foreground"><ImageOff className="h-4 w-4" /></div> : null}
    </div>
  );
}

/** A buyer's or seller's view of one live sale's evidence: the photo(s) taken on camera and the short sale clip. */
export function SaleEvidencePanel({ evidence, title }: { evidence: OrderEvidence | undefined; title: string }) {
  const [playing, setPlaying] = useState(false);
  const [zoom, setZoom] = useState<EvidenceItem | null>(null);
  const video = evidence?.items.find((i) => i.kind === "video") ?? null;
  const { url: videoUrl, failed: videoFailed } = useEvidenceUrl(video?.status === "verified" ? video.id : null, playing);
  const { url: zoomUrl } = useEvidenceUrl(zoom?.id ?? null, !!zoom);
  if (!evidence) return null;
  const photos = evidence.items.filter((i) => i.kind === "photo" && i.status === "verified");
  return (
    <div className="mt-2 rounded-lg bg-muted/40 p-2 text-[11px]" data-testid="sale-evidence">
      <p className="flex items-center gap-1 font-semibold"><ShieldCheck className="h-3.5 w-3.5 text-emerald-400" /> Live sale evidence</p>
      {photos.length > 0 ? (
        <div className="mt-1.5 flex flex-wrap gap-2">
          {photos.map((p) => (
            <button key={p.id} type="button" onClick={() => setZoom(p)} className="text-left" aria-label={`Open ${label(p.source)}`}>
              <EvidencePhoto item={p} alt={`${title} — ${label(p.source)}`} className="h-20 w-20" />
              <span className="mt-0.5 block max-w-20 text-[9px] leading-tight text-muted-foreground">{label(p.source)}</span>
            </button>
          ))}
        </div>
      ) : (
        <p className="mt-1 text-muted-foreground">{evidence.photoStatus === "missing" ? "No sale photo could be captured for this item. Our team has been notified." : "The sale photo is still being checked."}</p>
      )}
      {photos[0] && <p className="mt-1 text-muted-foreground">Verified live capture · {when(photos[0].capturedAt)}</p>}
      {video?.status === "verified" && !playing && (
        <button type="button" onClick={() => setPlaying(true)} className="mt-2 inline-flex items-center gap-1 rounded-lg bg-card px-2.5 py-1.5 font-semibold ring-1 ring-border/60"><Play className="h-3.5 w-3.5" /> Play sale clip</button>
      )}
      {playing && (videoUrl ? <StorageVideo src={videoUrl} controls autoPlay playsInline className="mt-2 max-h-72 w-full rounded-lg bg-black" /> : <p className="mt-2 text-muted-foreground">{videoFailed ? "The clip couldn't be loaded. Please try again." : "Loading clip…"}</p>)}
      {video?.flags.length ? <p className="mt-1 text-amber-400">Note: this clip was flagged as {video.flags.join(" and ")} footage.</p> : null}
      {evidence.videoStatus === "deleted" && <p className="mt-1 text-muted-foreground">The sale clip was removed after the retention period. Photos and your receipt are kept.</p>}
      {(evidence.videoStatus === "failed" || evidence.videoStatus === "missing") && <p className="mt-1 text-muted-foreground">No sale clip was saved for this item.</p>}
      <Dialog open={!!zoom} onOpenChange={(v) => { if (!v) setZoom(null); }}>
        <DialogContent className="max-w-2xl">
          <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{zoom ? `${label(zoom.source)} · ${when(zoom.capturedAt)}` : ""}</DialogDescription></DialogHeader>
          {zoomUrl ? <StorageImage src={zoomUrl} alt={title} className="max-h-[70dvh] w-full rounded-lg object-contain" /> : <p className="text-sm text-muted-foreground">Loading photo…</p>}
        </DialogContent>
      </Dialog>
    </div>
  );
}

type OrderRow = Record<string, any>;
const LINES: { key: string; label: string; unit: "cents" | "dollars" }[] = [
  { key: "amount", label: "Order amount", unit: "dollars" },
  { key: "shipping_amount", label: "Shipping (part of order amount)", unit: "dollars" },
  { key: "tax_cents", label: "Sales tax", unit: "cents" },
  { key: "platform_fee_cents", label: "Buyer fee", unit: "cents" },
  { key: "buyer_processing_fee_cents", label: "Processing fee", unit: "cents" },
  { key: "insurance_fee_cents", label: "Shipping protection", unit: "cents" },
  { key: "final_charged_total_cents", label: "Total charged", unit: "cents" },
  { key: "refunded_amount", label: "Refunded", unit: "dollars" },
];

/** One receipt for everything bought in the same live show. Every amount is shown exactly as stored on the order. */
export function LiveShowReceipt({ orders, evidence, open, onClose }: { orders: OrderRow[]; evidence: Map<string, OrderEvidence>; open: boolean; onClose: () => void }) {
  const totals = orders.map((o) => o["final_charged_total_cents"]);
  const allRecorded = totals.every((t) => t != null);
  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-h-[88dvh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Live show receipt</DialogTitle>
          <DialogDescription>{orders.length} item{orders.length === 1 ? "" : "s"} from this show{orders[0]?.["created_at"] ? ` · ${new Date(orders[0]["created_at"]).toLocaleDateString()}` : ""}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {orders.map((o) => {
            const photo = bestPhoto(evidence.get(o["id"]));
            return (
              <div key={o["id"]} className="rounded-xl border border-border/60 p-3">
                <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-3">
                  {photo ? <EvidencePhoto item={photo} alt={o["title"] ?? "Item"} className="h-20 w-20" /> : <div className="flex h-20 w-20 items-center justify-center rounded-lg bg-muted text-[9px] text-muted-foreground">No sale photo</div>}
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold">{o["title"]}</p>
                    <p className="font-mono text-[10px] text-muted-foreground">{o["order_number"] ?? String(o["id"]).slice(0, 8)}</p>
                    <p className="text-[10px] capitalize text-muted-foreground">{String(o["payment_status"] ?? "awaiting_payment").replace(/_/g, " ")}</p>
                  </div>
                </div>
                <dl className="mt-2 grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-0.5 text-[11px]">
                  {LINES.filter((l) => l.key !== "refunded_amount" || Number(o[l.key] ?? 0) > 0).map((l) => (
                    <div key={l.key} className="contents"><dt className={l.key === "final_charged_total_cents" ? "font-bold" : "text-muted-foreground"}>{l.label}</dt><dd className={`text-right ${l.key === "final_charged_total_cents" ? "font-bold" : ""}`}>{recorded(o[l.key], l.unit)}</dd></div>
                  ))}
                </dl>
              </div>
            );
          })}
          <div className="flex items-center justify-between rounded-xl bg-muted/50 px-3 py-2 text-sm font-bold">
            <span>Total charged for this show</span>
            <span>{allRecorded ? recorded(totals.reduce((a: number, t) => a + Number(t), 0), "cents") : "Not recorded"}</span>
          </div>
          <p className="text-[10px] text-muted-foreground">Amounts are shown exactly as recorded on each order. “Not recorded” means that value was not saved for the order (for example, before payment).</p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
