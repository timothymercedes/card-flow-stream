import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQueryClient } from "@tanstack/react-query";
import { Repeat2, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { PostTime } from "@/components/PageKit";
import { FeedAuthorAvatar } from "@/components/FeedAuthorAvatar";
import { SharedPostCardView, useReposts } from "@/components/PostShare";
import { SocialEngagement } from "@/components/SocialEngagement";
import { setPostRepost } from "@/lib/postShare.functions";
import type { RepostEntry } from "@/lib/postShare";

/** A repost always names both people and links to the original; it never looks like the reposter's own post.
 * Its reaction bar is the original post's, so a reaction on a repost counts on the original and shows on every repost of it. */
export function RepostItemView({ entry }: { entry: RepostEntry }) {
  const client = useQueryClient();
  const undo = useServerFn(setPostRepost);
  const [busy, setBusy] = useState(false);
  return (
    <div data-testid="repost-item" className="pb-panel relative p-4">
      <div className="mb-2 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
        <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground"><FeedAuthorAvatar userId={entry.reposterId} username={entry.reposterUsername} sizeClass="h-8 w-8" /><Repeat2 className="h-3.5 w-3.5 shrink-0 text-primary" /><span className="min-w-0 break-words">Reposted by <Link to="/@{$username}" params={{ username: entry.reposterUsername }} className="font-bold text-foreground hover:underline">@{entry.reposterUsername}</Link> · <PostTime iso={entry.createdAt} /></span></div>
        {entry.mine && <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={async () => { setBusy(true); try { await undo({ data: { source: entry.source, postId: entry.postId, on: false } }); await client.invalidateQueries({ queryKey: ["post-reposts"] }); await client.invalidateQueries({ queryKey: ["post-share"] }); toast.success("Repost removed"); } catch (e) { toast.error(e instanceof Error ? e.message : "The repost could not be removed."); } finally { setBusy(false); } }}><RotateCcw className="size-3.5" />Undo repost</Button>}
      </div>
      <SharedPostCardView card={entry.card} source={entry.source} postId={entry.postId} large />
      {/* The original post's own reactions, comments and repost count: reacting here reacts to the original. */}
      {entry.card.available && <SocialEngagement source={entry.source} postId={entry.postId} allowComments={entry.card.allowComments} />}
    </div>
  );
}

export function ProfileReposts({ userId }: { userId: string }) {
  const { user } = useAuth();
  const query = useReposts(user?.id, userId);
  if (!query.data?.enabled || !query.data.items.length) return null;
  return <section aria-label="Reposts" data-testid="profile-reposts" className="mb-6 space-y-3"><h3 className="text-sm font-bold">Reposts</h3>{query.data.items.map((entry) => <RepostItemView key={entry.id} entry={entry} />)}</section>;
}
