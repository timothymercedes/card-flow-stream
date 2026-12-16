import { StorageImage, StorageVideo } from '@/components/StorageMedia';
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { Archive, ArrowLeft, ChevronLeft, ChevronRight, Folder, FolderLock, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { AppShell } from "@/components/AppShell";
import { ProtectedImage, ProtectedVideo } from "@/components/ProtectedMedia";
import { listAdminContentArchive, openContentArchive } from "@/lib/contentArchiveAdmin.functions";
import { StaffAccessBanner, StaffAccessForm, useStaffAccessKeepAlive, type StaffAccess } from "@/components/security/StaffAccessGate";
import { accessDeniedText, accessEndedText } from "@/lib/staffAccess";
import { actOnRetainedContent } from "@/lib/retainedContent.functions";
import { ARCHIVE_FOLDERS, canOpenArchive, easternStamp, localStamp, type ArchiveFolder, type ArchiveRecord } from "@/lib/contentArchiveAdmin";

export const Route = createFileRoute("/admin/content-archive")({
  head: () => ({ meta: [
    { title: "Content Archive — PullBid Live Administration" },
    { name: "description", content: "Owner and Admin record of removed, edited and restored member content." },
    { property: "og:title", content: "Content Archive — PullBid Live Administration" },
    { property: "og:description", content: "Authorized personnel only." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
    { name: "robots", content: "noindex, nofollow" },
  ] }),
  component: Page,
});

const WAITING: Partial<Record<ArchiveFolder, string>> = {
  removed_reels: "Deleting a Reel today erases it. Keeping a copy here needs a database change that waits for your approval.",
  removed_comments: "Deleting a comment today erases it. Keeping the comment, its author and its post linked here needs a database change that waits for your approval.",
  removed_profile_photos: "Replaced and removed profile pictures are not kept yet. Keeping them needs a database change that waits for your approval.",
  removed_cover_photos: "Replaced and removed cover photos are not kept yet. Keeping them needs a database change that waits for your approval.",
};
const ACTION_LABEL: Record<string, string> = { "retained_content.remove": "Removed by staff", "retained_content.restore_private": "Restored to the author (private)", caption: "Caption edited", image: "Picture changed" };
type Result = { records: ArchiveRecord[]; total: number; page: number; pageSize: number; memberFound: boolean };

function Page() {
  const { user, loading } = useAuth();
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [access, setAccess] = useState<StaffAccess | null>(null);
  const [gate, setGate] = useState<{ error?: string; ended?: string; busy?: boolean }>({});
  const [folder, setFolder] = useState<ArchiveFolder | null>(null);
  const [username, setUsername] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [sort, setSort] = useState<"newest" | "oldest">("newest");
  const [eastern, setEastern] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const list = useServerFn(listAdminContentArchive);
  const openArchive = useServerFn(openContentArchive);
  const lock = (endedBecause?: string) => { setAccess(null); setFolder(null); setResult(null); setError(""); setGate({ ended: accessEndedText(endedBecause) }); };
  useStaffAccessKeepAlive(access, (next, endedBecause) => { if (next) setAccess(next); else lock(endedBecause); });
  async function submitReason(reason: string) {
    setGate({ busy: true });
    try {
      const r = await openArchive({ data: { reason } });
      if (r.ok) { setAccess({ session: r.session, expiresAt: r.expiresAt }); setGate({}); toast.success("Access granted and recorded"); }
      else setGate({ error: accessDeniedText(r.reason) });
    } catch (e) { setGate({ error: e instanceof Error && e.message === "forbidden" ? "This account is not allowed to open the Content Archive." : e instanceof Error ? e.message : "Access could not be recorded, so the archive stays locked." }); }
  }
  const act = useServerFn(actOnRetainedContent);

  useEffect(() => {
    if (loading) return;
    if (!user) { setAllowed(false); return; }
    supabase.from("user_roles").select("role").eq("user_id", user.id).then(({ data }) => setAllowed(canOpenArchive(((data ?? []) as { role: string }[]).map((r) => r.role))));
  }, [user, loading]);

  async function load(f: ArchiveFolder, page = 0) {
    if (!access) return;
    setBusy(true); setError("");
    try {
      setResult(await list({ data: { folder: f, sort, page, session: access.session, ...(username.trim() ? { username } : {}), ...(from ? { from } : {}), ...(to ? { to } : {}) } }));
    } catch (e) { if (e instanceof Error && e.message.startsWith("access_ended:")) { lock(e.message.slice(13)); return; } setResult(null); setError(e instanceof Error && e.message === "forbidden" ? "This account is not allowed to open the Content Archive." : e instanceof Error ? e.message : "The archive could not be opened."); }
    finally { setBusy(false); }
  }
  function open(f: ArchiveFolder) {
    const meta = ARCHIVE_FOLDERS.find((x) => x.key === f);
    setFolder(f); setResult(null); setError("");
    if (meta?.recorded) void load(f);
  }
  async function restore(r: ArchiveRecord) {
    const why = window.prompt("Reason for restoring. It goes back to its author only, never to the public:");
    if (!why || why.trim().length < 3 || !folder) return;
    try { await act({ data: { kind: r.type === "story" ? "story" : "post", id: r.id, action: "restore_private", reason: why } }); toast.success("Restored to the author and recorded"); await load(folder, result?.page ?? 0); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Could not restore"); }
  }
  const stamp = (iso: string | null) => (eastern ? easternStamp(iso) : localStamp(iso));

  if (loading || allowed === null) return <AppShell><p role="status" className="p-8 text-center text-sm text-muted-foreground">Checking access…</p></AppShell>;
  if (!allowed) return (
    <AppShell><div className="mx-auto my-16 max-w-md px-6 text-center" role="alert">
      <ShieldAlert className="mx-auto h-10 w-10 text-destructive" />
      <h1 className="mt-4 text-xl font-bold">Authorized personnel only</h1>
      <p className="mt-2 text-sm text-muted-foreground">The Content Archive is open to the Owner and authorized Admins. Nothing from it is shown to other accounts.</p>
      <Link to="/" className="mt-6 inline-flex min-h-11 items-center rounded-full bg-muted px-5 text-sm font-bold">Back to PullBid Live</Link>
    </div></AppShell>
  );

  const meta = folder ? ARCHIVE_FOLDERS.find((f) => f.key === folder) : null;
  const pages = result ? Math.max(1, Math.ceil(result.total / result.pageSize)) : 1;
  return (
    <AppShell>
      <div className="mx-auto w-full max-w-6xl px-4 py-6">
        <Link to="/admin-control" search={{ section: "audit" }} className="inline-flex min-h-11 items-center gap-1 text-sm font-bold text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" />Control Center</Link>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <Archive className="h-7 w-7 shrink-0 text-primary" />
          <div className="min-w-0"><h1 className="text-2xl font-black tracking-tight">Content Archive</h1><p className="text-sm text-muted-foreground">Removed, edited and restored member content. Owner and Admins only. Every folder you open is recorded.</p></div>
        </div>
        {!access ? (
          <div className="mt-5" data-testid="archive-locked">
            <StaffAccessForm testId="archive-access" title="The Content Archive is locked" busy={gate.busy === true} error={gate.error ?? null} ended={gate.ended ?? null} onSubmit={(r) => { void submitReason(r); }}
              about={<>Write why you are opening the archive, then press the button. Folders stay closed until the server authorizes and records your request. Refused attempts are recorded too.</>} />
            <ul className="mt-6 grid grid-cols-2 gap-3 opacity-60 sm:grid-cols-3 lg:grid-cols-4" aria-label="Archive folders (locked)">
              {ARCHIVE_FOLDERS.map((f) => <li key={f.key} className="flex min-h-24 flex-col items-start gap-2 rounded-2xl border border-border bg-card p-4"><FolderLock className="h-6 w-6 text-muted-foreground" aria-hidden /><span className="text-sm font-bold">{f.label}</span><span className="text-xs text-muted-foreground">Locked</span></li>)}
            </ul>
          </div>
        ) : (<>
        <div className="mt-5"><StaffAccessBanner access={access} label="Every folder you open is recorded." onLocked={() => lock("manual")} /></div>

        {!folder ? (
          <ul className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4" aria-label="Archive folders">
            {ARCHIVE_FOLDERS.map((f) => (
              <li key={f.key}><button type="button" onClick={() => open(f.key)} className="flex h-full min-h-28 w-full flex-col items-start gap-2 rounded-2xl border border-border bg-card p-4 text-left transition hover:border-primary">
                {f.recorded ? <Folder className="h-6 w-6 text-primary" /> : <FolderLock className="h-6 w-6 text-muted-foreground" />}
                <span className="text-sm font-bold">{f.label}</span>
                {!f.recorded && <span className="text-xs text-muted-foreground">{f.key === "removed_messages" ? "Separate protected tool" : "Not kept yet"}</span>}
              </button></li>
            ))}
          </ul>
        ) : (
          <section className="mt-6" aria-label={meta?.label}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-bold">{meta?.label}</h2>
              <button type="button" onClick={() => { setFolder(null); setResult(null); setError(""); }} className="inline-flex min-h-11 items-center gap-1 rounded-full bg-muted px-4 text-sm font-bold"><ArrowLeft className="h-4 w-4" />All folders</button>
            </div>
            {!meta?.recorded ? (
              <div className="mt-4 rounded-2xl border border-border bg-card p-5 text-sm">
                {folder === "removed_messages" ? (<>
                  <p>Removed and edited messages are private. They are reviewed in the protected message tool, which asks for a reason and limits what is shown.</p>
                  <Link to="/admin/message-evidence" className="mt-3 inline-flex min-h-11 items-center rounded-full bg-primary px-5 text-sm font-bold text-primary-foreground">Open message review</Link>
                </>) : <p>{WAITING[folder]}</p>}
              </div>
            ) : (<>
              <form onSubmit={(e) => { e.preventDefault(); void load(folder); }} className="mt-3 grid grid-cols-2 gap-2 rounded-2xl border border-border bg-card p-3 sm:grid-cols-[2fr_1fr_1fr_1fr_auto]">
                <label className="col-span-2 text-xs font-bold sm:col-span-1">Username<input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="@username" className="mt-1 block w-full rounded-lg bg-input px-3 py-2 text-sm font-normal" /></label>
                <label className="text-xs font-bold">From (ET)<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="mt-1 block w-full rounded-lg bg-input px-3 py-2 text-sm font-normal" /></label>
                <label className="text-xs font-bold">To (ET)<input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="mt-1 block w-full rounded-lg bg-input px-3 py-2 text-sm font-normal" /></label>
                <label className="text-xs font-bold">Sort<select value={sort} onChange={(e) => setSort(e.target.value === "oldest" ? "oldest" : "newest")} className="mt-1 block w-full rounded-lg bg-input px-3 py-2 text-sm font-normal"><option value="newest">Newest first</option><option value="oldest">Oldest first</option></select></label>
                <button type="submit" disabled={busy} className="col-span-2 min-h-11 self-end rounded-lg bg-primary px-5 text-sm font-bold text-primary-foreground disabled:opacity-50 sm:col-span-1">{busy ? "Searching…" : "Search"}</button>
              </form>
              <label className="mt-3 inline-flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={eastern} onChange={(e) => setEastern(e.target.checked)} className="h-4 w-4 accent-primary" />Show exact Eastern Time</label>
              {error && <p role="alert" className="mt-3 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
              {busy && !result && <p role="status" className="mt-4 text-sm text-muted-foreground">Opening folder…</p>}
              {result && !result.memberFound && <p className="mt-4 text-sm text-muted-foreground">No member has that username.</p>}
              {result && result.memberFound && result.records.length === 0 && <p className="mt-4 text-sm text-muted-foreground">Nothing in this folder matches.</p>}
              {result && result.records.length > 0 && (<>
                <p className="mt-4 text-xs text-muted-foreground">{result.total} record{result.total === 1 ? "" : "s"} · page {result.page + 1} of {pages}</p>
                <ul className="mt-2 space-y-3">
                  {result.records.map((r) => (
                    <li key={r.id} className="grid gap-3 rounded-2xl border border-border bg-card p-4 sm:grid-cols-[7rem_minmax(0,1fr)]">
                      <div className="h-28 w-28 overflow-hidden rounded-xl bg-muted">
                        {r.media_url ? (r.protected_media ? (r.is_video ? <ProtectedVideo src={r.media_url} className="h-full w-full object-cover" /> : <ProtectedImage src={r.media_url} alt="" className="h-full w-full object-cover" />)
                          : r.is_video ? <StorageVideo src={r.media_url} controls preload="none" className="h-full w-full object-cover" /> : <StorageImage src={r.media_url} alt="" loading="lazy" className="h-full w-full object-cover" />)
                          : <span className="flex h-full items-center justify-center px-2 text-center text-xs text-muted-foreground">{r.type === "story" ? "Media past its keep-until date" : "No picture or video"}</span>}
                      </div>
                      <div className="min-w-0 text-sm">
                        <p className="font-bold">{r.author_username ? `@${r.author_username}` : "Unknown author"} <span className="font-normal text-muted-foreground">· {r.type === "edit" ? "edit to a post" : r.type === "action" ? (r.parent_type ?? "content") : r.type}</span></p>
                        <p className="break-all text-xs text-muted-foreground">Account ID {r.author_id ?? "—"}{r.parent_id ? ` · ${r.parent_type} ID ${r.parent_id}` : ` · ID ${r.id}`}</p>
                        {r.type === "edit" ? (
                          <div className="mt-2 grid gap-2 sm:grid-cols-2">
                            <div className="rounded-lg bg-muted p-2"><p className="text-xs font-bold text-muted-foreground">Before this edit</p><p className="whitespace-pre-wrap break-words">{r.previous_content || "(no caption)"}</p>{r.previous_media_url && <a href={r.previous_media_url} target="_blank" rel="noreferrer" className="text-xs text-primary underline">Earlier picture</a>}</div>
                            <div className="rounded-lg bg-muted p-2"><p className="text-xs font-bold text-muted-foreground">Current version{r.removed_at ? " (since removed)" : ""}</p><p className="whitespace-pre-wrap break-words">{r.content || "(no caption)"}</p></div>
                          </div>
                        ) : <p className="mt-2 whitespace-pre-wrap break-words">{r.content || <span className="text-muted-foreground">(no caption)</span>}</p>}
                        <dl className="mt-2 grid grid-cols-1 gap-x-4 gap-y-1 text-xs text-muted-foreground sm:grid-cols-2">
                          <div><dt className="inline font-bold">Created: </dt><dd className="inline">{stamp(r.created_at)}</dd></div>
                          {r.edited_at && <div><dt className="inline font-bold">{r.type === "edit" ? "Edited: " : "Last edited: "}</dt><dd className="inline">{stamp(r.edited_at)}</dd></div>}
                          {r.removed_at && <div><dt className="inline font-bold">Removed: </dt><dd className="inline">{stamp(r.removed_at)}</dd></div>}
                          {r.removed_by && <div><dt className="inline font-bold">Removed by: </dt><dd className="inline">{r.removed_by === "owner" ? "the author" : r.removed_by === "admin" ? "staff" : r.removed_by}</dd></div>}
                          {r.action && <div><dt className="inline font-bold">Action: </dt><dd className="inline">{ACTION_LABEL[r.action] ?? r.action}</dd></div>}
                          {r.action_at && <div><dt className="inline font-bold">Action time: </dt><dd className="inline">{stamp(r.action_at)}</dd></div>}
                          {r.actor_username && <div><dt className="inline font-bold">Done by: </dt><dd className="inline">@{r.actor_username}</dd></div>}
                          {r.reason && <div className="sm:col-span-2"><dt className="inline font-bold">Reason: </dt><dd className="inline">{r.reason}</dd></div>}
                          {r.retain_until && <div><dt className="inline font-bold">Kept until: </dt><dd className="inline">{stamp(r.retain_until)}</dd></div>}
                          {r.comment_count !== null && <div><dt className="inline font-bold">Comments still attached: </dt><dd className="inline">{r.comment_count}</dd></div>}
                        </dl>
                        {r.media_urls.length > 1 && <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs">{r.media_urls.map((u, i) => <StorageImage key={u} src={u} alt={`Photo ${i + 1}`} className="h-20 w-20 object-contain" />)}</p>}
                        {r.can_restore && <button type="button" onClick={() => void restore(r)} className="mt-3 min-h-11 rounded-full bg-muted px-4 text-xs font-bold">Restore to author (private)</button>}
                      </div>
                    </li>
                  ))}
                </ul>
                <nav className="mt-4 flex items-center justify-between" aria-label="Archive pages">
                  <button type="button" disabled={busy || result.page === 0} onClick={() => void load(folder, result.page - 1)} className="inline-flex min-h-11 items-center gap-1 rounded-full bg-muted px-4 text-sm font-bold disabled:opacity-40"><ChevronLeft className="h-4 w-4" />Previous</button>
                  <button type="button" disabled={busy || result.page + 1 >= pages} onClick={() => void load(folder, result.page + 1)} className="inline-flex min-h-11 items-center gap-1 rounded-full bg-muted px-4 text-sm font-bold disabled:opacity-40">Next<ChevronRight className="h-4 w-4" /></button>
                </nav>
              </>)}
            </>)}
          </section>
        )}
        </>)}
      </div>
    </AppShell>
  );
}
