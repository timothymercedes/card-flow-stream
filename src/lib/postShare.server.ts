import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { isMissingSchema } from "./messaging";
import { SHARE_STATE_OFF, type RepostEntry, type ShareChannel, type ShareSource, type ShareState, type SharedPostCard } from "./postShare";

type Caller = SupabaseClient<Database>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Admin = SupabaseClient<any>;

/** The card one reader may see. Every call re-runs the post's own audience, block and moderation checks for that reader. */
export async function loadShareCard(caller: Caller, actor: string, source: ShareSource, postId: string, request: Request): Promise<SharedPostCard> {
  const social = await import("./socialInteractions.server");
  // The post's own access check and the details shown on the card are read together; the details are used only
  // when the check passes, and thrown away unseen when it does not.
  const details = source !== "feed" ? (async () => {
    const visitor = await import("./personalProfileVisitor.server");
    const db = await visitor.admin();
    const rows = await db.from("personal_social_media").select("id,kind").eq("post_id", postId).eq("slot", "post").order("created_at").limit(10);
    return { visitor, db, rows };
  })() : null;
  details?.catch(() => undefined);
  let post: Record<string, any>;
  try { post = await social.authorizeSocial(caller, actor, source, postId, request); } catch { return { available: false }; }
  const authorId = String(post["user_id"]);
  const base = { available: true as const, source, postId, authorId, caption: String(post["caption"] ?? ""), createdAt: String(post["created_at"]), allowComments: post["allow_comments"] !== false, mine: authorId === actor };
  if (!details) {
    if (authorId !== actor && post["moderation_status"] && post["moderation_status"] !== "approved") return { available: false };
    return { ...base, authorUsername: String(post["username"] ?? "member"), imageUrl: typeof post["image_url"] === "string" ? post["image_url"] : null, media: [] };
  }
  const { visitor, db, rows } = await details;
  const [identity, account] = await Promise.all([
    db.from("personal_social_identities").select("username").eq("user_id", authorId).maybeSingle(),
    db.from("profiles").select("username").eq("id", authorId).maybeSingle(),
  ]);
  const username = identity.data?.username ?? account.data?.username;
  if (!username) return { available: false };
  // Every picture is still checked for this reader; the checks run together instead of one after another.
  const list = rows.data ?? [];
  const allowed = await Promise.all(list.map((row) => visitor.authorizeMedia(db, actor, row.id)));
  const media: { id: string; kind: "image" | "video" }[] = [];
  list.forEach((row, i) => { if (allowed[i]) media.push({ id: row.id, kind: row.kind === "video" ? "video" : "image" }); });
  return { ...base, authorUsername: String(username), imageUrl: null, media };
}

export async function readShareState(db: Admin, actor: string, source: ShareSource, postId: string): Promise<ShareState> {
  const [mine, all] = await Promise.all([
    db.from("post_reposts").select("id").eq("user_id", actor).eq("source", source).eq("post_id", postId).maybeSingle(),
    db.from("post_reposts").select("id", { count: "exact", head: true }).eq("source", source).eq("post_id", postId),
  ]);
  if (isMissingSchema(mine.error) || isMissingSchema(all.error)) return SHARE_STATE_OFF;
  if (mine.error || all.error) throw new Error("Sharing details could not load. Please retry.");
  return { repostEnabled: true, reposted: !!mine.data, repostCount: all.count ?? 0 };
}

/** Returns true only when this call created the repost, so the author is told once. */
export async function applyRepost(db: Admin, actor: string, source: ShareSource, postId: string, on: boolean): Promise<boolean> {
  if (!on) {
    const r = await db.from("post_reposts").delete().eq("user_id", actor).eq("source", source).eq("post_id", postId);
    if (r.error) throw new Error(isMissingSchema(r.error) ? "Reposting is not turned on yet." : "The repost could not be removed. Please retry.");
    return false;
  }
  const r = await db.from("post_reposts").insert({ user_id: actor, source, post_id: postId });
  if (!r.error) return true;
  if (r.error.code === "23505") return false; // already reposted: one per member
  throw new Error(isMissingSchema(r.error) ? "Reposting is not turned on yet." : "The repost could not be saved. Please retry.");
}

/** One row per member, post, channel and recipient, so a repeated tap is not counted twice. Never fails the share itself. */
export async function recordShare(db: Admin, actor: string, source: ShareSource, postId: string, channel: ShareChannel, recipientId: string | null): Promise<boolean> {
  const r = await db.from("post_share_events").upsert({ user_id: actor, source, post_id: postId, channel, dedupe_key: recipientId ?? "" }, { onConflict: "user_id,source,post_id,channel,dedupe_key", ignoreDuplicates: true });
  return !r.error;
}

export type RepostScope = { kind: "feed" } | { kind: "user"; userId: string };
export async function listReposts(caller: Caller, db: Admin, viewer: string, scope: RepostScope, request: Request): Promise<{ enabled: boolean; items: RepostEntry[] }> {
  const visitor = await import("./personalProfileVisitor.server");
  let ids: string[];
  if (scope.kind === "user") {
    if (scope.userId !== viewer) {
      try { visitor.assertIsolatedPersonalProfile(request); } catch { return { enabled: true, items: [] }; }
      const { canSeeIdentity } = await import("./personalProfileAudience");
      const { testerHiddenFrom } = await import("./testerScope.server");
      const [identity, account, tier, hidden] = await Promise.all([
        db.from("personal_social_identities").select("audience").eq("user_id", scope.userId).maybeSingle(),
        db.from("profiles").select("id").eq("id", scope.userId).maybeSingle(),
        visitor.relationship(db, viewer, scope.userId),
        testerHiddenFrom(db, viewer, scope.userId).catch(() => true),
      ]);
      // A member who has not customized a social profile yet is public, exactly as their profile page treats them;
      // a saved audience (such as Only me) still decides. Every read that fails hides the list.
      if (identity.error || account.error || hidden || tier === "blocked" || (!identity.data && !account.data)) return { enabled: true, items: [] };
      if (!canSeeIdentity(tier, identity.data?.audience ?? "public")) return { enabled: true, items: [] };
    }
    ids = [scope.userId];
  } else {
    const [follows, blocks] = await Promise.all([
      db.from("follows").select("followee_id").eq("follower_id", viewer).limit(500),
      db.from("user_blocks").select("blocker_id,blocked_id").or(`blocker_id.eq.${viewer},blocked_id.eq.${viewer}`),
    ]);
    const hidden = new Set((blocks.data ?? []).map((b: { blocker_id: string; blocked_id: string }) => (b.blocker_id === viewer ? b.blocked_id : b.blocker_id)));
    ids = [viewer, ...(follows.data ?? []).map((f: { followee_id: string }) => f.followee_id).filter((id: string) => !hidden.has(id))];
  }
  const rows = await db.from("post_reposts").select("id,user_id,source,post_id,created_at").in("user_id", ids).order("created_at", { ascending: false }).limit(30);
  if (isMissingSchema(rows.error)) return { enabled: false, items: [] };
  if (rows.error) throw new Error("Reposts could not load. Please retry.");
  const list = (rows.data ?? []) as { id: string; user_id: string; source: ShareSource; post_id: string; created_at: string }[];
  if (!list.length) return { enabled: true, items: [] };
  // Names are read as the signed-in member: the lookup only names non-seller members to signed-in callers.
  const names = await caller.rpc("public_profiles_by_ids", { _ids: [...new Set(list.map((r) => r.user_id))] });
  const nameOf = new Map(((names.data ?? []) as { id: string; username: string | null }[]).map((p) => [p.id, p.username]));
  // Each original post is checked once for this reader, and all of them at the same time: a post reposted by
  // several people used to be checked once per repost, and every repost waited for the one before it.
  const named = list.filter((r) => nameOf.get(r.user_id));
  const cards = new Map<string, Promise<SharedPostCard>>();
  for (const r of named) {
    const key = `${r.source}:${r.post_id}`;
    if (!cards.has(key)) cards.set(key, loadShareCard(caller, viewer, r.source, r.post_id, request));
  }
  const items: RepostEntry[] = await Promise.all(named.map(async (r) => ({ id: r.id, reposterId: r.user_id, reposterUsername: nameOf.get(r.user_id)!, createdAt: r.created_at, mine: r.user_id === viewer, source: r.source, postId: r.post_id, card: await cards.get(`${r.source}:${r.post_id}`)! })));
  return { enabled: true, items };
}
