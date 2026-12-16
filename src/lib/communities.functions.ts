// PullBid Live — Communities (Priority 4).
// Official per-category communities with membership, a feed, likes and comments.
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { detectOffPlatform } from "@/lib/offPlatform";
import { ownCommunityLikes } from "./communityEngagement";
const OFF_PLATFORM_ERR = "For buyer and seller protection, payments must stay on PullBid Live.";

/** Respect blocks both ways for the (optional) signed-in caller; fails closed on a read error. */
async function hideBlockedAuthors<T extends { user_id: string }>(db: any, rows: T[], unavailable: string): Promise<T[]> {
  if (rows.length === 0) return rows;
  const { getRequestHeader } = await import("@tanstack/react-start/server");
  const auth = getRequestHeader("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  const me = token ? ((await db.auth.getUser(token)).data?.user?.id as string | undefined) : undefined;
  // Private testing program: testers' posts and comments reach only testers and staff.
  const { hiddenTesterIds } = await import("./testerScope.server");
  const testers = await hiddenTesterIds(db, me ?? null);
  if (testers.size) rows = rows.filter((c) => !testers.has(c.user_id));
  if (!me || rows.length === 0) return rows;
  const authors = [...new Set(rows.map((c) => c.user_id))].filter((id) => id !== me);
  if (authors.length === 0) return rows;
  const { data: blocks, error } = await db
    .from("user_blocks")
    .select("blocker_id, blocked_id")
    .or(`and(blocker_id.eq.${me},blocked_id.in.(${authors.join(",")})),and(blocked_id.eq.${me},blocker_id.in.(${authors.join(",")}))`);
  if (error) throw new Error(unavailable);
  const hidden = new Set(((blocks ?? []) as { blocker_id: string; blocked_id: string }[]).map((b) => (b.blocker_id === me ? b.blocked_id : b.blocker_id)));
  return rows.filter((c) => !hidden.has(c.user_id));
}

// Public: list all communities. Annotated with whether the (optional) caller is a member.
export const listCommunities = createServerFn({ method: "GET" }).handler(async () => {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin
    .from("communities")
    .select("id, slug, name, category, description, emoji, cover_url, member_count, post_count")
    .eq("is_official", true) // only official hubs are public (matches RLS)
    .order("member_count", { ascending: false });
  if (error) throw new Error(error.message);
  return data ?? [];
});

// Authenticated variant: which communities the current user has joined.
export const listMyCommunityIds = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const { data, error } = await supabase
      .from("community_members")
      .select("community_id")
      .eq("user_id", userId);
    if (error) throw new Error(error.message);
    return (data ?? []).map((r) => r.community_id as string);
  });

export const getCommunity = createServerFn({ method: "GET" })
  .inputValidator((input) => z.object({ slug: z.string().min(1).max(80) }).parse(input))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: community, error } = await supabaseAdmin
      .from("communities")
      .select("id, slug, name, category, description, emoji, cover_url, member_count, post_count")
      .eq("slug", data.slug)
      .eq("is_official", true) // only official hubs are public (matches RLS)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!community) throw new Error("Community not found");
    return community;
  });

// Public feed contains no individual's engagement records.
export const getCommunityFeed = createServerFn({ method: "GET" })
  .inputValidator((input) =>
    z.object({ communityId: z.string().uuid() }).strict().parse(input),
  )
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: posts, error } = await supabaseAdmin
      .from("community_posts")
      .select("id, user_id, body, image_url, like_count, comment_count, created_at")
      .eq("community_id", data.communityId)
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) throw new Error(error.message);
    const rows = await hideBlockedAuthors(supabaseAdmin, posts ?? [], "The feed is unavailable right now.");
    if (rows.length === 0) return [];

    // Author names come from the caller-level profile projection, so signed-out
    // visitors only see profiles the database shows to the public.
    const userIds = [...new Set(rows.map((p) => p.user_id))];
    const { getRequestHeader } = await import("@tanstack/react-start/server");
    const { requestReadClient } = await import("./securityAccount.server");
    const authorization = getRequestHeader("authorization") ?? "";
    const reader = requestReadClient(authorization.startsWith("Bearer ") && authorization.slice(7) ? authorization : undefined);
    const { data: profiles } = (await (reader.rpc as any)("public_profiles_by_ids", { _ids: userIds })) as {
      data: { id: string; username: string | null; avatar_url: string | null }[] | null;
    };
    const pmap = new Map((profiles ?? []).map((p) => [p.id, p]));

    return rows.map((p) => ({
      ...p,
      author_username: pmap.get(p.user_id)?.username ?? "Collector",
      author_avatar: pmap.get(p.user_id)?.avatar_url ?? null,
      liked_by_me: false,
    }));
  });

export const getMyCommunityLikes = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ postIds: z.array(z.string().uuid()).max(100) }).strict().parse(input))
  .handler(async ({ data, context }) => [...await ownCommunityLikes(context.supabase, context.userId, data.postIds)]);

export const joinCommunity = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ communityId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { error } = await supabase
      .from("community_members")
      .insert({ community_id: data.communityId, user_id: userId });
    if (error && !error.message.includes("duplicate")) throw new Error(error.message);
    return { ok: true };
  });

export const leaveCommunity = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ communityId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { error } = await supabase
      .from("community_members")
      .delete()
      .eq("community_id", data.communityId)
      .eq("user_id", userId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const createPost = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    z.object({
      communityId: z.string().uuid(),
      body: z.string().min(1).max(4000),
      image_url: z.string().max(2000).nullish(),
    }).parse(input),
  )
  .handler(async ({ data, context }) => {
    if (detectOffPlatform(data.body).risk === "high") throw new Error(OFF_PLATFORM_ERR);
    const { supabase, userId } = context;
    const { data: row, error } = await supabase
      .from("community_posts")
      .insert({ community_id: data.communityId, user_id: userId, body: data.body, image_url: data.image_url ?? null })
      .select()
      .single();
    if (error) throw new Error(error.message);
    return row;
  });

export const deletePost = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ postId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { error } = await supabase
      .from("community_posts")
      .delete()
      .eq("id", data.postId)
      .eq("user_id", userId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const toggleLike = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ postId: z.string().uuid(), like: z.boolean() }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    if (data.like) {
      const { error } = await supabase
        .from("community_post_likes")
        .insert({ post_id: data.postId, user_id: userId });
      if (error && !error.message.includes("duplicate")) throw new Error(error.message);
    } else {
      const { error } = await supabase
        .from("community_post_likes")
        .delete()
        .eq("post_id", data.postId)
        .eq("user_id", userId);
      if (error) throw new Error(error.message);
    }
    return { ok: true };
  });

export const getComments = createServerFn({ method: "GET" })
  .inputValidator((input) => z.object({ postId: z.string().uuid() }).parse(input))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: comments, error } = await supabaseAdmin
      .from("community_comments")
      .select("id, user_id, body, created_at")
      .eq("post_id", data.postId)
      .order("created_at", { ascending: true });
    if (error) throw new Error(error.message);
    let rows = comments ?? [];
    if (rows.length === 0) return [];
    rows = await hideBlockedAuthors(supabaseAdmin, rows, "Comments are unavailable right now.");
    if (rows.length === 0) return [];
    const userIds = [...new Set(rows.map((c) => c.user_id))];
    const { getRequestHeader } = await import("@tanstack/react-start/server");
    const { requestReadClient } = await import("./securityAccount.server");
    const authorization = getRequestHeader("authorization") ?? "";
    const reader = requestReadClient(authorization.startsWith("Bearer ") && authorization.slice(7) ? authorization : undefined);
    const { data: profiles, error: profileError } = (await (reader.rpc as any)("public_profiles_by_ids", { _ids: userIds })) as {
      data: { id: string; username: string | null; avatar_url: string | null }[] | null; error: { message: string } | null;
    };
    if (profileError) throw new Error("Comment authors could not load.");
    const pmap = new Map((profiles ?? []).map((p) => [p.id, p]));
    return rows.map((c) => ({
      ...c,
      author_username: pmap.get(c.user_id)?.username ?? "Collector",
      author_avatar: pmap.get(c.user_id)?.avatar_url ?? null,
    }));
  });

export const addComment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    z.object({ postId: z.string().uuid(), body: z.string().min(1).max(2000) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    if (detectOffPlatform(data.body).risk === "high") throw new Error(OFF_PLATFORM_ERR);
    const { supabase, userId } = context;
    const { data: row, error } = await supabase
      .from("community_comments")
      .insert({ post_id: data.postId, user_id: userId, body: data.body })
      .select()
      .single();
    if (error) throw new Error(error.message);
    return row;
  });
