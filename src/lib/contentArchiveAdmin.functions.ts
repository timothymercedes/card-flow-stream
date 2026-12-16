import { recordMediaReference } from './storageMedia';
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { assertStaffCodeUnlocked } from "./staffCode.server";
import { mediaReference } from "./securityMediaPolicy";
import { POST_PHOTO_BUCKET } from "./personalPostPhoto";
import { notInDatabase } from "./personalPostRemoval.server";
import { ARCHIVE_PAGE_SIZE, RECORDED_FOLDERS, canOpenArchive, easternDayBounds, isVideoUrl, type ArchiveFolder, type ArchiveRecord } from "./contentArchiveAdmin";

// Owner and Admin only. The check runs on the server for every request, so hiding the
// page link is never what keeps other accounts out.
async function archiveStaff(ctx: { supabase: any; userId: string }) {
  const active = await ctx.supabase.rpc("security_actor_active");
  if (active.error || active.data !== true) throw new Error("forbidden");
  await assertStaffCodeUnlocked(ctx.supabase);
  const { data, error } = await ctx.supabase.from("user_roles").select("role").eq("user_id", ctx.userId);
  if (error || !canOpenArchive(((data ?? []) as { role: string }[]).map((r) => r.role))) throw new Error("forbidden");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as any;
}

const input = z.object({
  folder: z.enum(RECORDED_FOLDERS as [ArchiveFolder, ...ArchiveFolder[]]),
  username: z.string().trim().max(60).optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  sort: z.enum(["newest", "oldest"]).default("newest"),
  page: z.number().int().min(0).max(10_000).default(0),
  session: z.string().uuid(),
});

const blank = (folder: ArchiveFolder, type: ArchiveRecord["type"], id: string): ArchiveRecord => ({
  id, folder, type, author_id: null, author_username: null, content: null, previous_content: null, media_url: null, media_urls: [], previous_media_url: null,
  is_video: false, protected_media: false, parent_id: null, parent_type: null, created_at: null, edited_at: null, removed_at: null,
  removed_by: null, reason: null, retain_until: null, action: null, actor_username: null, action_at: null, comment_count: null, can_restore: false,
});

/** Step one: the reason is submitted, the database authorizes and records it, and only then may folders be opened. */
export const openContentArchive = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ reason: z.string().trim().min(1).max(1000) }).parse(d))
  .handler(async ({ data, context }) => {
    await archiveStaff(context as any);
    const { openStaffAccess } = await import("./staffAccess.server");
    const opened = await openStaffAccess((context as any).supabase, "content_archive", null, "Content Archive", data.reason);
    return opened.ok ? { ok: true as const, session: opened.session, expiresAt: opened.expiresAt } : { ok: false as const, reason: opened.reason };
  });

export const listAdminContentArchive = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => input.parse(d))
  .handler(async ({ data, context }) => {
    const db = await archiveStaff(context as any);
    const userId = (context as any).userId as string;
    // Folders open only inside an access the database granted and recorded, and only while it is still open.
    const { checkStaffAccess } = await import("./staffAccess.server");
    const access = await checkStaffAccess((context as any).supabase, data.session, true);
    if (!access.active || access.category !== "content_archive") throw new Error(`access_ended:${access.active ? "not_found" : access.reason}`);
    const reason = access.reason;
    const from = data.from ? easternDayBounds(data.from, false) : null;
    const to = data.to ? easternDayBounds(data.to, true) : null;
    const asc = data.sort === "oldest";
    const start = data.page * ARCHIVE_PAGE_SIZE, end = start + ARCHIVE_PAGE_SIZE - 1;

    let subject: string | null = null;
    const name = (data.username ?? "").replace(/^@/, "").replace(/[^a-zA-Z0-9_.-]/g, "");
    if (name) {
      const { data: prof } = await db.from("profiles").select("id").ilike("username", name).maybeSingle();
      if (!prof) { await log(db, userId, data, reason, 0); return { records: [] as ArchiveRecord[], total: 0, page: data.page, pageSize: ARCHIVE_PAGE_SIZE, memberFound: false }; }
      subject = prof.id as string;
    }
    const window = (q: any, col: string) => { if (from) q = q.gte(col, from); if (to) q = q.lt(col, to); return q.order(col, { ascending: asc }).range(start, end); };

    let records: ArchiveRecord[] = [], total = 0;
    if (data.folder === "removed_posts" || data.folder === "removed_photos" || data.folder === "removed_videos") {
      let q = db.from("posts").select("*", { count: "exact" }).not("deleted_at", "is", null);
      if (subject) q = q.eq("user_id", subject);
      if (data.folder !== "removed_posts") q = q.not("image_url", "is", null);
      if (data.folder === "removed_videos") q = q.or("image_url.ilike.%.mp4%,image_url.ilike.%.webm%,image_url.ilike.%.mov%");
      if (data.folder === "removed_photos") q = q.not("image_url", "ilike", "%.mp4%").not("image_url", "ilike", "%.webm%").not("image_url", "ilike", "%.mov%");
      const res = await window(q, "deleted_at");
      if (res.error) throw new Error("Archive could not be read.");
      total = res.count ?? 0;
      const rows = (res.data ?? []) as any[];
      const ids = rows.map((r) => r.id);
      const [comments, edits] = ids.length ? await Promise.all([
        db.from("post_comments").select("post_id").in("post_id", ids).limit(5000),
        db.from("post_edits").select("post_id,edited_at").in("post_id", ids).order("edited_at", { ascending: false }).limit(2000),
      ]) : [{ data: [] }, { data: [] }];
      const count = new Map<string, number>(); for (const c of (comments.data ?? []) as any[]) count.set(c.post_id, (count.get(c.post_id) ?? 0) + 1);
      const lastEdit = new Map<string, string>(); for (const e of (edits.data ?? []) as any[]) if (!lastEdit.has(e.post_id)) lastEdit.set(e.post_id, e.edited_at);
      records = rows.map((r) => ({ ...blank(data.folder, "post", r.id), author_id: r.user_id, author_username: r.username, content: r.caption, media_url: r.image_url, is_video: isVideoUrl(r.image_url),
        created_at: r.created_at, edited_at: lastEdit.get(r.id) ?? null, removed_at: r.deleted_at, removed_by: r.deleted_by, reason: r.deletion_reason, retain_until: r.retain_until, comment_count: count.get(r.id) ?? 0, can_restore: true }));
    } else if (data.folder === "removed_profile_posts") {
      let q = db.from("personal_social_removed_posts").select("*", { count: "exact" });
      if (subject) q = q.eq("user_id", subject);
      const res = await window(q, "removed_at");
      if (res.error) throw new Error(notInDatabase(res.error) ? "Deleted profile posts are not kept yet. Keeping them needs a database change that waits for your approval." : "Archive could not be read.");
      total = res.count ?? 0;
      const rows = (res.data ?? []) as any[];
      const people = [...new Set(rows.map((r) => r.user_id))];
      const { data: profs } = people.length ? await db.from("profiles").select("id,username").in("id", people) : { data: [] };
      const nameOf = new Map(((profs ?? []) as any[]).map((p) => [p.id, p.username as string]));
      records = rows.map((r) => { const urls = ((r.media ?? []) as any[]).map((_m, i) => recordMediaReference("archive", r.id, String(i)));
        return { ...blank(data.folder, "post", r.id), author_id: r.user_id, author_username: nameOf.get(r.user_id) ?? null, content: r.caption, media_url: urls[0] ?? null, media_urls: urls,
          created_at: r.created_at, removed_at: r.removed_at, removed_by: r.removed_by === r.user_id ? "owner" : r.removed_by, comment_count: ((r.comments ?? []) as any[]).length }; });
    } else if (data.folder === "removed_stories") {
      let q = db.from("stories").select("*", { count: "exact" }).not("deleted_at", "is", null);
      if (subject) q = q.eq("user_id", subject);
      const res = await window(q, "deleted_at");
      if (res.error) throw new Error("Archive could not be read.");
      total = res.count ?? 0;
      records = ((res.data ?? []) as any[]).map((r) => ({ ...blank(data.folder, "story", r.id), author_id: r.user_id, author_username: r.username, content: r.caption,
        media_url: Date.parse(r.retain_until ?? "") > Date.now() ? mediaReference("story", r.id, true, reason) : null, protected_media: true, is_video: r.media_type === "video",
        created_at: r.created_at, removed_at: r.deleted_at, removed_by: r.deleted_by, reason: r.deletion_reason, retain_until: r.retain_until, can_restore: true }));
    } else if (data.folder === "edited_history") {
      let q = db.from("post_edits").select("*", { count: "exact" });
      if (subject) q = q.eq("user_id", subject);
      const res = await window(q, "edited_at");
      if (res.error) throw new Error("Archive could not be read.");
      total = res.count ?? 0;
      const rows = (res.data ?? []) as any[];
      const ids = [...new Set(rows.map((r) => r.post_id))];
      const { data: posts } = ids.length ? await db.from("posts").select("id,username,caption,image_url,created_at,deleted_at").in("id", ids) : { data: [] };
      const byId = new Map(((posts ?? []) as any[]).map((p) => [p.id, p]));
      records = rows.map((r) => { const p = byId.get(r.post_id); return { ...blank(data.folder, "edit", r.id), author_id: r.user_id, author_username: p?.username ?? null, content: p?.caption ?? null, previous_content: r.prev_caption,
        media_url: p?.image_url ?? null, previous_media_url: r.prev_image_url, is_video: isVideoUrl(p?.image_url), parent_id: r.post_id, parent_type: "post" as const, created_at: p?.created_at ?? null, edited_at: r.edited_at,
        removed_at: p?.deleted_at ?? null, action: r.action }; });
    } else {
      const actions = data.folder === "restored" ? ["retained_content.restore_private"] : ["retained_content.remove", "retained_content.restore_private"];
      let q = db.from("admin_action_log").select("*", { count: "exact" }).in("action", actions);
      if (subject) q = q.eq("subject_user_id", subject);
      const res = await window(q, "created_at");
      if (res.error) throw new Error("Archive could not be read.");
      total = res.count ?? 0;
      const rows = (res.data ?? []) as any[];
      const people = [...new Set(rows.flatMap((r) => [r.admin_id, r.subject_user_id]).filter(Boolean))];
      const { data: profs } = people.length ? await db.from("profiles").select("id,username").in("id", people) : { data: [] };
      const nameOf = new Map(((profs ?? []) as any[]).map((p) => [p.id, p.username as string]));
      records = rows.map((r) => { const before = (r.before_state ?? {}) as any; return { ...blank(data.folder, "action", r.id), author_id: r.subject_user_id, author_username: nameOf.get(r.subject_user_id) ?? null,
        content: typeof before.caption === "string" ? before.caption : null, parent_id: r.target_id, parent_type: r.target_table === "stories" ? "story" as const : "post" as const,
        created_at: typeof before.created_at === "string" ? before.created_at : null, removed_at: typeof before.deleted_at === "string" ? before.deleted_at : null,
        reason: r.reason, action: r.action, actor_username: nameOf.get(r.admin_id) ?? null, action_at: r.created_at }; });
    }
    await log(db, userId, data, reason, records.length);
    return { records, total, page: data.page, pageSize: ARCHIVE_PAGE_SIZE, memberFound: true };
  });

// Every look into the archive is written to the existing administration audit log.
async function log(db: any, adminId: string, data: z.infer<typeof input>, reason: string, shown: number) {
  const audit = await db.from("admin_action_log").insert({ admin_id: adminId, action: "content_archive.viewed", target_table: "content_archive", reason,
    after_state: { session: data.session, folder: data.folder, username: data.username ?? null, from: data.from ?? null, to: data.to ?? null, sort: data.sort, page: data.page, shown } });
  if (audit.error) throw new Error("This review could not be recorded, so nothing was shown.");
}
