import { tx, useTxLanguage, memberErrorText } from "@/lib/phase2Text";
import { smartScanPhotoForViewer } from "@/lib/smartScan";
import { useAuth } from "@/hooks/useAuth";
import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { ExternalLink, ShieldCheck } from "lucide-react";

export function SmartScanPhoto({ evidenceId, version = "derivative", thumbnail = true, reference, verifiedAt }: { evidenceId: string; version?: "original" | "derivative"; thumbnail?: boolean; reference: string; verifiedAt: string }) {
  useTxLanguage();
  const { user } = useAuth();
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => setOpen(false), [evidenceId, version, user?.id]);
  useEffect(() => {
    let cancelled = false, objectUrl: string | null = null;
    setUrl(null); setLoadedFor(null); setFailed(false);
    void (async () => {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) { if (!cancelled) setFailed(true); return; }
      const response = await fetch(`/api/smart-scan-media/${evidenceId}?version=${version}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" }).catch(() => null);
      if (!response?.ok) { if (!cancelled) setFailed(true); return; }
      objectUrl = URL.createObjectURL(await response.blob());
      if (!cancelled) { setUrl(objectUrl); setLoadedFor(data.session!.user.id); } else URL.revokeObjectURL(objectUrl);
    })();
    return () => { cancelled = true; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [evidenceId, version, user?.id, refresh]);
  const visibleUrl = smartScanPhotoForViewer(user?.id, loadedFor) ? url : null;
  if (failed) return <span className="text-[10px] text-muted-foreground">{tx("Private photo unavailable")}</span>;
  return <>
    <button data-inspection-safe type="button" disabled={!visibleUrl} onClick={() => { setOpen(true); setRefresh(n => n + 1); }} className="group inline-flex items-center gap-2 text-left" aria-label={tx("View PB Smart Scan package photo {{reference}}", { reference })}>
      <span className={`${thumbnail ? "h-20 w-28" : "h-28 w-40"} shrink-0 overflow-hidden rounded-md border border-border bg-muted`}>
        {visibleUrl ? <img src={visibleUrl} alt={tx("Privacy-protected package photo")} className="h-full w-full object-contain" /> : <span className="block h-full w-full animate-pulse bg-muted" />}
      </span>
      {thumbnail && <span className="text-[10px] font-semibold text-primary"><span className="block">{tx("Package prepared")}</span><span className="mt-0.5 inline-flex items-center gap-1"><ExternalLink className="h-3 w-3" /> {tx("View photo")}</span></span>}
    </button>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-3xl">
        <DialogHeader><DialogTitle className="flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-primary" /> {tx("PB Smart Scan Verified")}</DialogTitle></DialogHeader>
        <p className="text-xs text-muted-foreground">{tx("{{reference}} · {{time}} · Preparation evidence only, not carrier acceptance.", { reference, time: new Date(verifiedAt).toLocaleString() })}</p>
        {visibleUrl && <img src={visibleUrl} alt={tx("Full privacy-protected package photo with PB Smart Scan stamp")} className="max-h-[75dvh] w-full rounded-lg object-contain" />}
      </DialogContent>
    </Dialog>
  </>;
}
