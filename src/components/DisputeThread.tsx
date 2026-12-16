import { StorageImage } from '@/components/StorageMedia';
import { useEffect, useState } from "react";
import { managedStorageUpload } from "@/lib/uploadTasks";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { toast } from "sonner";
import { Send, Paperclip } from "lucide-react";
import { buildEvidencePath, isDisputeClosedForParties, isMissingRpc, PARTICIPANT_DISPUTE_THREAD_PROJECTION } from "@/lib/disputeWorkflow";
import { memberErrorText, tx, useTxLanguage } from "@/lib/phase2Text";

type Msg = { user_id: string; username: string; role: "reporter" | "reported" | "admin"; body: string; at: string };

interface Props {
  disputeId: string;
  canPost?: boolean;
  /** Optional: allow the parties (not admins) to attach evidence photos. */
  allowEvidence?: boolean;
}

export function DisputeThread({ disputeId, canPost = true, allowEvidence = true }: Props) {
  useTxLanguage();
  const { user, profile } = useAuth();
  const [dispute, setDispute] = useState<any | null>(null);
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [signedUrls, setSignedUrls] = useState<Record<string, string>>({});

  async function load() {
    const { data } = await supabase
      .from("disputes")
      .select(PARTICIPANT_DISPUTE_THREAD_PROJECTION)
      .eq("id", disputeId)
      .maybeSingle();
    setDispute(data);
  }
  useEffect(() => { load(); }, [disputeId]);

  // Load evidence through the signed-in session on every view. No shareable link
  // is created, so access ends as soon as the viewer's permission is removed.
  useEffect(() => {
    setSignedUrls({});
    const entries: string[] = dispute?.evidence_urls || [];
    if (entries.length === 0) { setSignedUrls({}); return; }
    let cancelled = false;
    const created: string[] = [];
    (async () => {
      const next: Record<string, string> = {};
      for (const entry of entries) {
        const m = entry.match(/dispute-evidence\/(.+)$/);
        const path = (m ? m[1]! : entry).split("?")[0]!;
        const { data } = await supabase.storage.from("dispute-evidence").download(path);
        if (cancelled) return;
        if (data) {
          const url = URL.createObjectURL(data);
          created.push(url);
          next[entry] = url;
        }
      }
      if (!cancelled) setSignedUrls(next);
    })();
    return () => { cancelled = true; created.forEach((u) => URL.revokeObjectURL(u)); };
  }, [dispute?.evidence_urls, user?.id]);

  async function send() {
    if (!user || !body.trim()) return;
    setBusy(true);
    const { error } = await supabase.rpc("append_dispute_message", {
      _dispute_id: disputeId,
      _body: body.trim(),
      _username: profile?.username || "user",
    });
    setBusy(false);
    if (error) return toast.error(memberErrorText(error));
    setBody("");
    load();
  }

  async function uploadEvidence(file: File) {
    if (!user) return;
    if (file.size > 8 * 1024 * 1024) return toast.error(tx("Photo must be under 8MB"));
    setUploading(true);
    const path = buildEvidencePath(user.id, disputeId, file.name);
    const { error: upErr } = await managedStorageUpload("dispute-evidence", path, file, { contentType: file.type, label: "Dispute evidence" });
    if (upErr) { setUploading(false); return toast.error(memberErrorText(upErr)); }
    // The database checks the caller, dispute and uploaded object before appending the path.
    let { error } = await (supabase.rpc as any)("attach_dispute_evidence", { p_dispute_id: disputeId, p_object_path: path });
    if (isMissingRpc(error)) {
      // Pre-V7 database only: legacy behaviour until the dispute migration is applied.
      const next = [...(dispute?.evidence_urls || []), path];
      ({ error } = await supabase.from("disputes").update({ evidence_urls: next }).eq("id", disputeId));
    }
    setUploading(false);
    if (error) return toast.error(memberErrorText(error));
    toast.success(tx("Evidence added"));
    load();
  }

  if (!dispute) return <p className="text-[11px] text-muted-foreground">{tx("Loading thread…")}</p>;

  const closed = isDisputeClosedForParties(dispute.status);

  return (
    <div className="mt-2 space-y-2">
      <div className="max-h-64 space-y-1.5 overflow-y-auto rounded-lg bg-muted/30 p-2">
        {(dispute.messages || []).length === 0 && (
          <p className="text-center text-[11px] text-muted-foreground">{tx("No messages yet.")}</p>
        )}
        {(dispute.messages || []).map((m: Msg, i: number) => (
          <div key={i} className={`rounded-lg px-2 py-1.5 text-xs ${
            m.role === "admin" ? "bg-primary/15" : m.user_id === user?.id ? "bg-card ml-6" : "bg-card mr-6"
          }`}>
            <p className="text-[10px] font-semibold text-muted-foreground capitalize">
              {m.username} · {m.role}
            </p>
            <p className="whitespace-pre-wrap">{m.body}</p>
            <p className="mt-0.5 text-[9px] text-muted-foreground/70">{new Date(m.at).toLocaleString()}</p>
          </div>
        ))}
      </div>

      {dispute.evidence_urls?.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {dispute.evidence_urls.map((u: string) => {
            const src = signedUrls[u];
            if (!src) return null;
            return (
              <a key={u} href={src} target="_blank" rel="noreferrer">
                <StorageImage src={src} alt={tx("Evidence photo")} className="h-14 w-14 rounded object-cover ring-1 ring-border/60" />
              </a>
            );
          })}
        </div>
      )}

      {canPost && !closed && (
        <div className="flex items-center gap-1.5">
          <input
            value={body}
            onChange={(e) => setBody(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") send(); }}
            placeholder={tx("Reply…")}
            className="flex-1 rounded-lg bg-input px-3 py-2 text-xs outline-none"
          />
          {allowEvidence && [dispute.reporter_id, dispute.reported_user_id, dispute.buyer_id, dispute.seller_id].includes(user?.id) && (
            <label className="cursor-pointer rounded-lg bg-muted px-2 py-2 text-muted-foreground hover:text-foreground" title={tx("Add evidence photo")}>
              <Paperclip className="h-4 w-4" />
              <input
                type="file"
                accept="image/*"
                className="hidden"
                disabled={uploading}
                onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadEvidence(f); e.target.value = ""; }}
              />
            </label>
          )}
          <button
            onClick={send}
            disabled={busy || !body.trim()}
            className="rounded-lg bg-primary px-3 py-2 text-primary-foreground disabled:opacity-50"
            aria-label={tx("Send")}
          >
            <Send className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  );
}
