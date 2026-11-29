import { createClient } from "@supabase/supabase-js";
import { bazaarMediaAllowed, claimMediaAllowed, currentStaff, storageObjectPath, storyMediaAllowed, type MediaActor } from "./securityMediaPolicy";

const headers = { "Cache-Control": "private, no-store, max-age=0", "CDN-Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox", "Vary": "Authorization" };
export const mediaDenied = () => new Response("Media unavailable.", { status: 404, headers });

export async function authorizeMedia(db: any, actor: MediaActor, kind: string, ref: string, review: boolean) {
  if (kind === "bazaar") {
    const path = storageObjectPath(ref, "bazaar-media");
    // External supplier images are allowed only through an exact catalog association below.
    const external = !path && /^https:\/\//.test(ref);
    const storeId = path?.split("/")[0];
    let store: any;
    let publicAssociation = false;
    if (external) {
      const { data, error } = await db.from("bazaar_products").select("id,store_id,status").contains("images", [ref]).limit(2);
      if (error || !data?.length || data.some((p: any) => p.store_id !== data[0].store_id)) return null;
      const result = await db.from("bazaar_stores").select("id,status,owner_id").eq("id", data[0].store_id).maybeSingle();
      if (result.error) return null;
      store = result.data; publicAssociation = data.some((p: any) => p.status === "published");
      if (!publicAssociation) publicAssociation = await genuineComingSoon(db, data.filter((p: any) => p.status === "draft").map((p: any) => p.id));
    } else {
      if (!storeId || !/^[0-9a-f-]{36}$/i.test(storeId)) return null;
      const result = await db.from("bazaar_stores").select("id,status,owner_id,logo_url,cover_url").eq("id", storeId).maybeSingle();
      if (result.error) return null;
      store = result.data;
      publicAssociation = !!store && [store.logo_url, store.cover_url].some((u) => u && storageObjectPath(u, "bazaar-media") === path);
      if (!publicAssociation) {
        const products = await db.from("bazaar_products").select("id,status").eq("store_id", storeId).contains("images", [ref]).limit(2);
        if (products.error) return null;
        publicAssociation = products.data?.some((p: any) => p.status === "published") ?? false;
        if (!publicAssociation) publicAssociation = await genuineComingSoon(db, (products.data ?? []).filter((p: any) => p.status === "draft").map((p: any) => p.id));
      }
    }
    if (!store) return null;
    const membership = actor ? await db.from("bazaar_store_members").select("role").eq("store_id", store.id).eq("user_id", actor.id).maybeSingle() : { data: null, error: null };
    if (membership.error || !bazaarMediaAllowed(actor, store, membership.data?.role ?? null, publicAssociation)) return null;
    return external ? { external: ref, bucket: "bazaar-media", path: "" } : { bucket: "bazaar-media", path: path ?? "" };
  }
  if (kind === "claim") {
    if (!actor) return null;
    const { data: evidence, error } = await db.from("insurance_claim_evidence").select("file_path,claim_id,uploaded_by").eq("id", ref).maybeSingle();
    if (error || !evidence) return null;
    const claim = await db.from("insurance_claims").select("claimant_user_id,order_id").eq("id", evidence.claim_id).maybeSingle();
    if (claim.error || !claim.data) return null;
    const order = await db.from("orders").select("buyer_id,seller_id").eq("id", claim.data.order_id).maybeSingle();
    if (order.error || !order.data || !claimMediaAllowed(actor, { ...claim.data, ...order.data })) return null;
    const path = storageObjectPath(evidence.file_path, "insurance-evidence");
    return path?.startsWith(`${evidence.uploaded_by}/${claim.data.order_id}/`) ? { bucket: "insurance-evidence", path } : null;
  }
  if (kind === "story") {
    const { data: story, error } = await db.from("stories").select("id,user_id,image_url,visibility,deleted_at,retain_until,expires_at,moderation_status").eq("id", ref).maybeSingle();
    if (error || !story) return null;
    const privacy = await db.rpc("can_view_story", { _story_owner: story.user_id, _visibility: story.visibility, _viewer: actor?.id ?? null });
    const highlighted = await db.rpc("story_is_highlighted", { _story_id: story.id });
    // Block checks apply in both directions, even for public and highlighted stories.
    const blocks = actor && actor.id !== story.user_id ? await db.from("user_blocks").select("blocker_id,blocked_id").in("blocker_id", [actor.id, story.user_id]).in("blocked_id", [actor.id, story.user_id]).limit(1) : { data: [], error: null };
    if (privacy.error || highlighted.error || blocks.error || (!review && blocks.data?.length)) return null;
    if (!storyMediaAllowed(actor, story, privacy.data === true, highlighted.data === true, review)) return null;
    const path = storageObjectPath(story.image_url, "stories");
    return path && path.split("/")[0] === story.user_id ? { bucket: "stories", path } : null;
  }
  return null;
}

// Match the existing public Coming Soon projection: genuine CJ supplier drafts only.
async function genuineComingSoon(db: any, ids: string[]) {
  if (!ids.length) return false;
  const { data, error } = await db.from("bazaar_supplier_product_links")
    .select("product_id,bazaar_suppliers!inner(is_demo,kind)").in("product_id", ids)
    .eq("bazaar_suppliers.is_demo", false).eq("bazaar_suppliers.kind", "cj").limit(1);
  return !error && !!data?.length;
}

export async function serveSecurityMedia(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const kind = params.get("kind") ?? "", ref = params.get("ref") ?? "";
    if (!["bazaar", "story", "claim"].includes(kind) || !ref || ref.length > 1500) return mediaDenied();
    const key = process.env["SUPABASE_PUBLISHABLE_KEY"], url = process.env["SUPABASE_URL"];
    if (!key || !url) return mediaDenied();
    const authorization = request.headers.get("authorization");
    const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: (input, init) => {
      const h = new Headers(init?.headers); h.set("apikey", key);
      if (authorization) h.set("Authorization", authorization);
      else if (key.startsWith("sb_")) h.delete("Authorization");
      return fetch(input, { ...init, headers: h });
    } } });
    let actor: MediaActor = null;
    if (authorization) {
      if (!authorization.startsWith("Bearer ")) return mediaDenied();
      const user = await db.auth.getUser(authorization.slice(7));
      if (user.error || !user.data.user) return mediaDenied();
      const active = await db.rpc("security_actor_active");
      const roles = await db.from("user_roles").select("role").eq("user_id", user.data.user.id);
      if (active.error || active.data !== true || roles.error) return mediaDenied();
      actor = { id: user.data.user.id, active: true, roles: roles.data?.map((r) => r.role) ?? [] };
    }
    if (kind === "claim" && !actor) return mediaDenied();
    const review = params.get("review") === "1";
    const reason = params.get("reason")?.trim() ?? "";
    if (review && (!currentStaff(actor) || kind !== "story" || reason.length < 3 || reason.length > 300)) return mediaDenied();
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const media = await authorizeMedia(supabaseAdmin, actor, kind, ref, params.get("review") === "1");
    if (!media) return mediaDenied();
    // Recheck authority after storage/provider latency, immediately before releasing bytes.
    const stillAllowed = async () => {
      let fresh = actor;
      if (actor) {
        const active = await db.rpc("security_actor_active");
        const roles = await db.from("user_roles").select("role").eq("user_id", actor.id);
        if (active.error || active.data !== true || roles.error) return false;
        fresh = { ...actor, roles: roles.data?.map((r) => r.role) ?? [] };
      }
      if (!await authorizeMedia(supabaseAdmin, fresh, kind, ref, review)) return false;
      if (review && fresh) {
        const audit = await supabaseAdmin.from("admin_action_log").insert({ admin_id: fresh.id, action: "retained_story.media_viewed", target_table: "stories", target_id: ref, reason });
        if (audit.error) return false;
      }
      return true;
    };
    if ("external" in media && media.external) {
      const source = new URL(media.external);
      // No arbitrary host fetches, credentials, custom ports or redirects.
      if (source.protocol !== "https:" || source.username || source.password || source.port || source.search || source.hash || !/^(?:[^.]+\.)*(?:cjdropshipping\.com|cjcommerce\.com|shopify\.com|shopifycdn\.com)$/.test(source.hostname)) return mediaDenied();
      // Published Workers accept manual/follow, not error. Never follow redirects.
      const response = await fetch(source, { redirect: "manual", signal: AbortSignal.timeout(8000) });
      if (!response.ok || !response.headers.get("content-type")?.startsWith("image/")) return mediaDenied();
      if (!await stillAllowed()) return mediaDenied();
      return new Response(response.body, { headers: { ...headers, "Content-Type": response.headers.get("content-type") ?? "image/jpeg" } });
    }
    const file = await supabaseAdmin.storage.from(media.bucket).download(media.path);
    if (file.error || !file.data) return mediaDenied();
    if (!await stillAllowed()) return mediaDenied();
    return new Response(file.data, { headers: { ...headers, "Content-Type": file.data.type || "application/octet-stream" } });
  } catch { return mediaDenied(); }
}