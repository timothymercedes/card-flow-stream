import { useEffect, useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Ban, Clock, ExternalLink, Flag, MessageCircle, Send, ShieldAlert, UserPlus, VolumeX } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { FollowButton } from "@/components/FollowButton";
import { ReportDialog } from "@/components/ReportDialog";
import { UserAvatar } from "@/components/UserAvatar";
import { useAuthGate } from "@/hooks/useAuthGate";
import { useCollabInvite } from "@/hooks/useCollabInvite";
import { notifyDirectMessageFn } from "@/lib/commNotify.functions";
import { confirmOffPlatform } from "@/lib/offPlatformGuard";
import { QUICK_MESSAGE_MAX, sendQuickMessage } from "@/lib/quickMessage";

export type LiveUserTarget = { userId?: string | null; username: string };
export type LiveUserModTools = {
  /** "removed", "muted" or anything else for no restriction. */
  restriction: (userId: string) => string | null;
  warn: (target: { userId: string; username: string }) => void | Promise<void>;
  act: (target: { userId: string; username: string }, action: "mute" | "timeout" | "ban" | "unmute" | "unban") => void | Promise<void>;
};

type Person = { id: string; username: string; avatar_url: string | null };

async function findPerson(target: LiveUserTarget): Promise<Person | null> {
  if (target.userId) {
    const { data } = await supabase.rpc("public_profiles_by_ids", { _ids: [target.userId] });
    const row = data?.[0];
    return { id: target.userId, username: row?.username || target.username, avatar_url: row?.avatar_url ?? null };
  }
  const search = supabase.rpc as unknown as (fn: string, args: object) => Promise<{ data: Person[] | null }>;
  const { data } = await search("search_public_profiles", { _query: target.username, _limit: 10 });
  const row = (data ?? []).find((p) => String(p.username).toLowerCase() === target.username.toLowerCase());
  return row ? { id: row.id, username: row.username, avatar_url: row.avatar_url ?? null } : null;
}

/**
 * The one card behind every username in a live show (join and leave lines, chat senders, @mentions).
 * It opens over the room, so the show keeps playing; nothing here navigates away unless the member chooses to.
 */
export function LiveUserCard({
  target, onClose, viewer, streamId, hostId, isHost, modIds, blockedIds, mod,
}: {
  target: LiveUserTarget | null;
  onClose: () => void;
  viewer: { id: string; username: string } | null;
  streamId: string;
  hostId: string;
  isHost: boolean;
  modIds: ReadonlySet<string>;
  blockedIds: ReadonlySet<string>;
  /** Given only to the host and moderators of this show. */
  mod?: LiveUserModTools | undefined;
}) {
  const { requireAuth } = useAuthGate();
  const client = useQueryClient();
  const notifyDm = useServerFn(notifyDirectMessageFn);
  const invite = useCollabInvite(streamId, hostId, viewer?.username || "host");
  const [writing, setWriting] = useState(false);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [blocking, setBlocking] = useState(false);
  // Opened after the card closes, so the report window is never hidden behind it.
  const [reportOf, setReportOf] = useState<Person | null>(null);
  const key = target ? (target.userId || target.username.toLowerCase()) : "";
  useEffect(() => { setWriting(false); setText(""); }, [key]);

  const person = useQuery({
    queryKey: ["live-user-card", key],
    enabled: !!target,
    staleTime: 60_000,
    queryFn: () => findPerson(target as LiveUserTarget),
  });
  const who = person.data ?? null;
  const self = !!who && who.id === viewer?.id;
  const role = !who ? null : who.id === hostId ? "Host" : modIds.has(who.id) ? "Mod" : null;
  const blocked = !!who && blockedIds.has(who.id);
  const canModerate = !!mod && !!who && !self && who.id !== hostId;
  const restriction = canModerate && who ? mod.restriction(who.id) : null;

  async function sendMessage(e: FormEvent) {
    e.preventDefault();
    if (!who || sending || !requireAuth("message") || !viewer) return;
    if (!confirmOffPlatform(text)) return;
    setSending(true);
    const result = await sendQuickMessage(viewer, who.id, text);
    setSending(false);
    if (!result.ok) { toast.error(result.problem); return; }
    void notifyDm({ data: { messageId: result.id } }).catch(() => {});
    setText(""); setWriting(false);
    toast.success(`Message sent to @${who.username}`);
  }

  async function toggleBlock() {
    if (!who || blocking || !requireAuth("block") || !viewer) return;
    setBlocking(true);
    const { error } = blocked
      ? await supabase.from("user_blocks").delete().eq("blocker_id", viewer.id).eq("blocked_id", who.id)
      : await supabase.from("user_blocks").insert({ blocker_id: viewer.id, blocked_id: who.id });
    setBlocking(false);
    if (error) { toast.error(blocked ? "Couldn't unblock. Please try again." : "Couldn't block. Please try again."); return; }
    void client.invalidateQueries({ queryKey: ["follow-state"] });
    toast.success(blocked ? `@${who.username} unblocked` : `@${who.username} blocked. You won't see their messages.`);
    if (!blocked) onClose();
  }

  const row = "flex min-h-11 items-center justify-center gap-1.5 rounded-xl px-3 text-sm font-bold disabled:opacity-50";
  return (<>
    {reportOf && <ReportDialog targetType="user" targetId={reportOf.id} targetLabel={`@${reportOf.username}`} open onOpenChange={(open) => { if (!open) setReportOf(null); }} />}
    <Dialog open={!!target} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent data-testid="live-user-card" className="z-[210] flex max-h-[85dvh] max-w-xs flex-col gap-3 overflow-y-auto rounded-2xl p-4">
        <div className="flex items-center gap-3 pr-6">
          <UserAvatar username={who?.username ?? target?.username ?? ""} avatarUrl={who?.avatar_url ?? null} size="lg" noLink userId={who?.id ?? null} />
          <div className="min-w-0">
            <DialogTitle className="truncate text-base">@{who?.username ?? target?.username}</DialogTitle>
            <DialogDescription className="text-xs">
              {person.isLoading ? "Loading…" : !who ? "This member could not be found." : self ? "This is you." : role ? `${role} of this show` : "In this live show. The show keeps playing."}
            </DialogDescription>
          </div>
        </div>

        {who && !self && (
          <>
            <div className="grid grid-cols-2 gap-2">
              <FollowButton userId={who.id} size="md" className="min-h-11 justify-center !rounded-xl !text-sm" />
              <button type="button" aria-expanded={writing} onClick={() => { if (requireAuth("message")) setWriting((v) => !v); }} className={`${row} bg-muted text-foreground`}>
                <MessageCircle className="h-4 w-4" />Message
              </button>
            </div>
            {writing && (
              <form onSubmit={sendMessage} className="flex gap-2">
                <input autoFocus value={text} maxLength={QUICK_MESSAGE_MAX} onChange={(e) => setText(e.target.value)} aria-label={`Private message to @${who.username}`}
                  placeholder={`Message @${who.username}…`} className="min-h-11 min-w-0 flex-1 rounded-xl border border-input bg-background px-3 text-base outline-hidden focus:ring-2 focus:ring-ring" />
                <button type="submit" disabled={sending || !text.trim()} aria-label="Send private message" className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground disabled:opacity-50"><Send className="h-4 w-4" /></button>
              </form>
            )}
            {isHost && who.id !== hostId && (
              <button type="button" disabled={invite.isPending} onClick={() => invite.mutate({ id: who.id, username: who.username })} className={`${row} bg-primary/15 text-primary`}>
                <UserPlus className="h-4 w-4" />{invite.isPending ? "Sending…" : "Collab"}
              </button>
            )}
            {canModerate && mod && (
              <fieldset className="space-y-2 rounded-xl bg-muted/60 p-2">
                <legend className="px-1 text-xs font-bold text-muted-foreground">Mod actions</legend>
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" data-testid="mod-warn" onClick={() => void mod.warn({ userId: who.id, username: who.username })} className={`${row} col-span-2 bg-background text-xs`}><ShieldAlert className="h-3.5 w-3.5" />Send warning</button>
                  {restriction !== "removed" && <>
                    <button type="button" onClick={() => void mod.act({ userId: who.id, username: who.username }, "mute")} className={`${row} bg-background text-xs`}><VolumeX className="h-3.5 w-3.5" />Mute</button>
                    <button type="button" onClick={() => void mod.act({ userId: who.id, username: who.username }, "timeout")} className={`${row} bg-background text-xs`}><Clock className="h-3.5 w-3.5" />5m timeout</button>
                    <button type="button" onClick={() => void mod.act({ userId: who.id, username: who.username }, "ban")} className={`${row} bg-background text-xs text-destructive`}><Ban className="h-3.5 w-3.5" />Remove from this live</button>
                  </>}
                  <button type="button" onClick={() => void mod.act({ userId: who.id, username: who.username }, restriction === "removed" ? "unban" : "unmute")} className={`${row} bg-background text-xs`}>{restriction === "removed" ? "Let back in" : "Lift mute"}</button>
                </div>
                <p className="px-1 text-[11px] text-muted-foreground">A warning is posted in Public Chat. Mute hides their chat and blocks bidding. A removal is for this live only and can be lifted any time.</p>
              </fieldset>
            )}
            <div className="grid grid-cols-2 gap-2">
              <button type="button" disabled={blocking} onClick={() => void toggleBlock()} className={`${row} bg-muted text-xs text-foreground`}><Ban className="h-3.5 w-3.5" />{blocked ? "Unblock" : "Block"}</button>
              <button type="button" onClick={() => { if (!requireAuth("report")) return; setReportOf(who); onClose(); }} className={`${row} bg-muted text-xs text-foreground`}><Flag className="h-3.5 w-3.5" />Report</button>
            </div>
          </>
        )}
        {who && (
          <Link to="/@{$username}" params={{ username: who.username }} target="_blank" rel="noopener" className="flex min-h-11 items-center justify-center gap-1.5 rounded-xl text-xs font-semibold text-muted-foreground hover:text-foreground">
            <ExternalLink className="h-3.5 w-3.5" />View profile in a new tab
          </Link>
        )}
      </DialogContent>
    </Dialog>
  </>);
}
