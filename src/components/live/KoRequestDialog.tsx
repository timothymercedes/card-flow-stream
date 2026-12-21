import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { loadKoLiveHosts, sendKoRequest } from "@/lib/koData";
import { KO_VIEWER_DESCRIPTION, type KoLiveHost } from "@/lib/koRules";
import { toast } from "sonner";

export function KoRequestDialog({ open, onClose, memberId, targetStreamId }: { open: boolean; onClose: () => void; memberId: string | undefined; targetStreamId?: string }) {
  const [hosts, setHosts] = useState<KoLiveHost[]>([]);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [sending, setSending] = useState<string | null>(null);
  const [sent, setSent] = useState<Set<string>>(new Set());
  useEffect(() => {
    setHosts([]); setSent(new Set()); if (!open) return;
    let active = true; setLoading(true); setFailed(false);
    loadKoLiveHosts().then((rows) => { if (active) setHosts(rows.filter((h) => h.accepts_requests && !h.is_private && h.seller_id !== memberId && (!targetStreamId || h.stream_id === targetStreamId))); })
      .catch(() => { if (active) setFailed(true); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [open, memberId, targetStreamId]);
  return <Dialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}><DialogContent className="max-h-[85dvh] overflow-y-auto">
    <DialogHeader><DialogTitle>KickOut (K.O.)</DialogTitle></DialogHeader>
    <p className="text-sm text-muted-foreground">{KO_VIEWER_DESCRIPTION}</p>
    <p className="text-sm text-muted-foreground">Any signed-in member can ask a host who accepts requests, even without watching or being live. The host decides. Your destination must be live before viewers can be sent there.</p>
    {!memberId && <p className="text-sm">Sign in to send a request.</p>}
    {loading && <p role="status">Checking hosts…</p>}
    {failed && <p role="alert">Live hosts could not be loaded. Close and reopen to try again.</p>}
    {!loading && !failed && !hosts.length && <p>No eligible hosts are accepting requests right now.</p>}
    {hosts.map((h) => <div key={h.stream_id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-xl bg-muted p-3">
      <div className="min-w-0"><p className="break-words font-bold">@{h.username || "host"}</p><p className="break-words text-xs text-muted-foreground">{h.title}</p></div>
      <Button type="button" disabled={!memberId || !!sending || sent.has(h.stream_id)} onClick={async () => {
        if (!memberId || sending) return; setSending(h.stream_id);
        try { const result = await sendKoRequest({ fromSellerId: memberId, toStreamId: h.stream_id });
          if (!result.ok) toast.error(result.message); else { setSent((s) => new Set(s).add(h.stream_id)); toast.success(result.already ? "You already sent this host a request" : "KickOut request sent"); }
        } finally { setSending(null); }
      }}>{sent.has(h.stream_id) ? "Sent" : sending === h.stream_id ? "Sending…" : "Request K.O."}</Button>
    </div>)}
  </DialogContent></Dialog>;
}
