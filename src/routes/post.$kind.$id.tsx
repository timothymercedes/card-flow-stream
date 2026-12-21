import { StorageImage } from '@/components/StorageMedia';
import { createFileRoute, Link } from "@tanstack/react-router";
import { FeedVideoItem } from "@/components/FeedPhotoItem";
import { isFeedVideoUrl } from "@/lib/feedVideo";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { FileText, Lock, Pencil } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { EmptyPanel } from "@/components/PageKit";
import { SocialEngagement } from "@/components/SocialEngagement";
import { PersonalVisitorMedia } from "@/components/PersonalVisitorMedia";
import { useAuth } from "@/hooks/useAuth";
import { useReturnTo } from "@/hooks/useReturnTo";
import { sourceOfKind } from "@/lib/postShare";
import { getSharedPost } from "@/lib/postShare.functions";
import { saveOwnPost } from "@/lib/postEdit.functions";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

// One stable page per community post. The same audience, block and moderation checks as the feed and
// the profile decide what appears, so a shared link never shows more than the reader could already see.
export const Route = createFileRoute("/post/$kind/$id")({
  component: PostPage,
  head: () => ({ meta: [
    { title: "Post — PullBid Live" },
    { name: "description", content: "A post shared from the PullBid Live community." },
    { name: "robots", content: "noindex, nofollow" },
    { property: "og:title", content: "A post on PullBid Live" },
    { property: "og:description", content: "Open PullBid Live to see this post." },
    { property: "og:type", content: "article" }, { name: "twitter:card", content: "summary" },
  ] }),
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function PostPage() {
  const { kind, id } = Route.useParams();
  const { user, loading } = useAuth();
  const returnTo = useReturnTo();
  const source = sourceOfKind(kind);
  const valid = !!source && UUID.test(id);
  const load = useServerFn(getSharedPost);
  const query = useQuery({ queryKey: ["post-share", user?.id, source, id], queryFn: () => load({ data: { source: source!, postId: id } }), enabled: !!user && valid, staleTime: 15_000, retry: false });
  const card = query.data?.card;
  // The author can change the wording here too; the same post is updated, never a copy.
  const saveOwn = useServerFn(saveOwnPost), qc = useQueryClient();
  const [draft, setDraft] = useState<string | null>(null), [saving, setSaving] = useState(false);
  async function saveCaption() {
    if (!card?.available || draft === null || saving) return;
    setSaving(true);
    try {
      await saveOwn({ data: { source: card.source, id: card.postId, caption: draft } });
      await query.refetch();
      void qc.invalidateQueries({ queryKey: ["community-feed"] }); void qc.invalidateQueries({ queryKey: ["feed-profile-posts"] }); void qc.invalidateQueries({ queryKey: ["personal-candidate"] });
      setDraft(null); toast.success("Changes saved");
    } catch (e) { toast.error(e instanceof Error ? e.message : "Your change could not be saved. Please try again."); }
    finally { setSaving(false); }
  }
  return (
    <AppShell>
      <div className="mx-auto w-full max-w-2xl px-4 py-4">
        <h1 className="mb-3 flex items-center gap-2 text-xl font-black tracking-tight"><FileText className="h-5 w-5 shrink-0 text-highlight" />Post</h1>
        {!valid ? <EmptyPanel icon={Lock} title="This post is no longer available" actions={<Link to="/feed" className="inline-flex min-h-11 items-center rounded-full bg-primary px-5 text-sm font-black text-primary-foreground">Go to the feed</Link>} />
          : loading ? <EmptyPanel role="status" compact>Loading post…</EmptyPanel>
          : !user ? <EmptyPanel icon={Lock} title="Sign in to see this post" actions={<Link to="/auth" search={{ returnTo }} className="inline-flex min-h-11 items-center rounded-full bg-primary px-5 text-sm font-black text-primary-foreground">Sign in</Link>}>Posts follow the privacy their author chose, so we need to know who is looking.</EmptyPanel>
          : query.isPending ? <EmptyPanel role="status" compact>Loading post…</EmptyPanel>
          : query.isError ? <EmptyPanel role="alert" tone="error" title="This post couldn't load" actions={<button type="button" onClick={() => void query.refetch()} className="min-h-11 rounded-full bg-muted px-5 text-sm font-bold">Try again</button>} />
          : !card?.available ? <EmptyPanel icon={Lock} title="This post is no longer available" actions={<Link to="/feed" className="inline-flex min-h-11 items-center rounded-full bg-primary px-5 text-sm font-black text-primary-foreground">Go to the feed</Link>}>It may have been removed, or its author limited who can see it.</EmptyPanel>
          : (
            <article data-testid="post-detail" className="pb-panel p-4">
              <div className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
                <Link to="/@{$username}" params={{ username: card.authorUsername }} className="min-w-0 truncate font-black text-primary hover:underline">@{card.authorUsername}</Link>
                <time className="text-xs text-muted-foreground">{new Date(card.createdAt).toLocaleString()}</time>
                {card.mine && draft === null && <Button variant="outline" size="sm" className="ml-auto min-h-11 shrink-0" onClick={() => setDraft(card.caption)}><Pencil />Edit post</Button>}
              </div>
              {draft !== null ? (
                <div className="mt-2 space-y-2">
                  <Textarea aria-label="Edit post text" value={draft} maxLength={5000} disabled={saving} onChange={(e) => setDraft(e.target.value)} />
                  <div className="flex justify-end gap-2"><Button variant="outline" className="min-h-11" disabled={saving} onClick={() => setDraft(null)}>Cancel</Button><Button className="min-h-11" disabled={saving} onClick={() => void saveCaption()}>{saving ? "Saving…" : "Save changes"}</Button></div>
                </div>
              ) : card.caption && <p className="mt-2 whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">{card.caption}</p>}
              {card.imageUrl && (isFeedVideoUrl(card.imageUrl) ? <FeedVideoItem src={card.imageUrl} caption={`Video posted by @${card.authorUsername}`} /> : <StorageImage src={card.imageUrl} alt={`Photo posted by @${card.authorUsername}`} className="mt-3 max-h-[70dvh] w-full rounded-lg object-contain" />)}
              {card.media.length > 0 && <div className={`mt-3 grid gap-2 overflow-hidden rounded-lg ${card.media.length > 1 ? "sm:grid-cols-2" : ""}`}>{card.media.map((m) => <PersonalVisitorMedia key={m.id} id={m.id} kind={m.kind} viewer={user.id} post={{ username: card.authorUsername, date: card.createdAt, caption: card.caption, engagement: { source: card.source, postId: card.postId, photoId: m.id, allowComments: card.allowComments } }} />)}</div>}
              <SocialEngagement source={card.source} postId={card.postId} allowComments={card.allowComments} defaultOpen />
            </article>
          )}
      </div>
    </AppShell>
  );
}
