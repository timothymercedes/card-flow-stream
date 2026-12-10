import { PageTitle } from "@/components/PageKit";
import { Archive as HeroIcon } from "lucide-react";
import { ProtectedImage } from "@/components/ProtectedMedia";
import { mediaReference } from "@/lib/securityMediaPolicy";
import { fetchProtectedMedia } from "@/lib/protectedMedia";
import { Button } from "@/components/ui/button";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { AppShell } from "@/components/AppShell";
import { Switch } from "@/components/ui/switch";
import { StoryHighlights } from "@/components/StoryHighlights";
import { removeStoryFromProfile, saveStoryToProfile, setStoryArchive, showsInArchive } from "@/lib/savedStories";
import { tx, useTxLanguage } from "@/lib/phase2Text";

export const Route = createFileRoute("/stories_/archive")({
  component: StoryArchive,
  head: () => ({ meta: [
    { title: "My Story Archive — PullBid Live" },
    { name: "description", content: "Your private archive of past Stories on PullBid Live." },
    { property: "og:title", content: "My Story Archive — PullBid Live" },
    { property: "og:description", content: "Replay, download or delete your past Stories." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
});

type Row = { id: string; image_url: string; caption: string | null; created_at: string; expires_at: string; visibility: string; keep_in_archive: boolean; onProfile?: boolean; views?: number; url?: string };

function StoryArchive() {
  useTxLanguage();
  const { user } = useAuth();
  const [collectionsKey, setCollectionsKey] = useState(0);
  const [rows, setRows] = useState<Row[] | null>(null);

  async function load() {
    if (!user) return;
    const { data } = await supabase.from("stories").select("id,image_url,caption,created_at,expires_at,visibility,keep_in_archive").eq("user_id", user.id).order("created_at", { ascending: false }).limit(200);
    const all = (data as Row[]) || [];
    const allIds = all.map((r) => r.id);
    // Which of my Stories are saved to the profile (in any of my collections).
    const { data: saved } = allIds.length ? await supabase.from("story_highlight_items").select("story_id").in("story_id", allIds) : { data: [] as { story_id: string }[] };
    const onProfile = new Set((saved || []).map((i) => i.story_id));
    // A Story with the archive switched off is still listed while it is live or saved to the profile, so its choices stay reachable.
    const list = all.filter((r) => showsInArchive(r) || onProfile.has(r.id));
    const ids = list.map((r) => r.id);
    const { data: views } = ids.length ? await supabase.from("story_views").select("story_id").in("story_id", ids) : { data: [] as any[] };
    const vc = new Map<string, number>();
    for (const v of (views as any[]) || []) vc.set(v.story_id, (vc.get(v.story_id) || 0) + 1);
    setRows(list.map((r) => ({ ...r, onProfile: onProfile.has(r.id), url: mediaReference("story", r.id), views: vc.get(r.id) || 0 })));
  }
  useEffect(() => { setRows(null); load(); }, [user?.id]);

  async function setProfile(r: Row, on: boolean) {
    if (!user) return;
    try {
      if (on) await saveStoryToProfile(supabase, user.id, r.id); else await removeStoryFromProfile(supabase, r.id);
      toast.success(tx(on ? "Saved to your profile." : "Removed from your profile."));
      setCollectionsKey((k) => k + 1);
    } catch { toast.error(tx("That change could not be saved. Please try again.")); }
    void load();
  }
  async function setArchive(r: Row, keep: boolean) {
    try {
      await setStoryArchive(supabase, r.id, keep);
      toast.success(tx(keep ? "Kept in your archive." : "This Story will leave your archive when its 24 hours end."));
    } catch { toast.error(tx("That change could not be saved. Please try again.")); }
    void load();
  }
  async function del(r: Row) {
    if (!confirm("Delete this Story from your archive?")) return;
    const { error } = await (supabase.rpc as any)("soft_delete_story", { _story_id: r.id });
    if (error) return toast.error(error.message);
    toast.success("Deleted");
    load();
  }

  if (!user) return <AppShell><div className="pb-hero mx-auto my-10 w-[calc(100%-2rem)] max-w-md px-6 py-10 text-center"><h1 className="text-xl font-bold">Story Archive</h1><p className="mt-2 text-sm text-muted-foreground">Sign in to see your past Stories.</p><Link to="/auth" search={{ returnTo: "/stories/archive" }} className="mt-4 inline-block rounded-xl bg-primary px-5 py-3 text-sm font-bold text-primary-foreground">Sign in</Link></div></AppShell>;

  return (
    <AppShell>
      <div className="mx-auto max-w-4xl px-4 py-6">
        <div className="pb-hero mb-4 p-4 sm:p-5"><PageTitle icon={HeroIcon} tone="highlight" title={<>My Story Archive</>} subtitle={<>Only you can see this. Stories leave the public row after 24 hours but stay here. They never go public again on their own.</>} /></div>
        <section aria-label={tx("My collections")} className="pb-panel mb-4 p-3 sm:p-4"><h2 className="text-sm font-bold">{tx("My collections")}</h2><StoryHighlights key={collectionsKey} userId={user.id} grid /></section>
        {rows === null ? <p className="mt-6 text-sm text-muted-foreground">Loading…</p> : rows.length === 0 ? <p className="mt-6 text-sm text-muted-foreground">No Stories yet.</p> : (
          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
            {rows.map((r) => {
              const live = new Date(r.expires_at) > new Date();
              return (
                <article key={r.id} data-testid="archive-story" className="overflow-hidden rounded-2xl border border-border bg-card">
                  <div className="relative aspect-[9/16] bg-muted">
                    {r.url && <ProtectedImage src={r.url} alt={r.caption || "Story"} className="h-full w-full object-cover" />}
                    <span className={`absolute left-2 top-2 rounded-full px-2 py-0.5 text-[10px] font-bold ${live ? "bg-primary text-primary-foreground" : "bg-background/80"}`}>{live ? "Live now" : "Archived"}</span>
                  </div>
                  <div className="space-y-1 p-2 text-xs">
                    {r.caption && <p className="line-clamp-2">{r.caption}</p>}
                    <p className="text-muted-foreground">{new Date(r.created_at).toLocaleString()} · {r.views} views</p>
                    <label className="flex min-h-9 items-center justify-between gap-2"><span className="font-bold">{tx("On profile")}</span><Switch checked={r.onProfile === true} onCheckedChange={(v) => void setProfile(r, v)} aria-label={tx("On profile")} /></label>
                    <label className="flex min-h-9 items-center justify-between gap-2"><span className="font-bold">{tx("In archive")}</span><Switch checked={r.keep_in_archive} onCheckedChange={(v) => void setArchive(r, v)} aria-label={tx("In archive")} /></label>
                    <div className="flex gap-2">
                      {r.url && <Button size="sm" variant="secondary" onClick={async () => { try { const url = await fetchProtectedMedia(mediaReference("story", r.id)); const a = document.createElement("a"); a.href = url; a.download = "story"; a.click(); window.setTimeout(() => URL.revokeObjectURL(url), 1000); } catch { toast.error("Media unavailable."); } }}>Download</Button>}
                      <button onClick={() => del(r)} className="rounded-lg bg-destructive px-2 py-1 font-bold text-destructive-foreground">Delete</button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </AppShell>
  );
}
