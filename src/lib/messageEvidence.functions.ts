import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export type EvidenceRow = {
  id: string; scope: "dm" | "live"; event: string; message_id: string; created_at: string; message_created_at: string | null;
  actor: string | null; author: string | null; counterpart: string | null; stream_id: string | null;
  prev_content: string | null; has_attachment: boolean; reason: string | null; report_id: string | null;
  retain_until: string; legal_hold: boolean;
};

/**
 * Safety and dispute review of edited, unsent, removed and reported messages.
 * Owner and admins only, a written reason every time, and the view is logged (owner-readable) before anything is returned.
 */
export const listMessageEvidence = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({
    username: z.string().trim().min(1).max(60),
    reason: z.string().trim().min(10).max(300),
    scope: z.enum(["all", "dm", "live"]).default("all"),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const ctx = context as { supabase: any; userId: string };
    const active = await ctx.supabase.rpc("security_actor_active");
    if (active.error || active.data !== true) throw new Error("forbidden");
    const { data: roles, error } = await ctx.supabase.from("user_roles").select("role").eq("user_id", ctx.userId).in("role", ["admin", "owner"]);
    if (error || !roles?.length) throw new Error("forbidden");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = supabaseAdmin as any;
    const name = data.username.replace(/^@/, "").replace(/[^a-zA-Z0-9_.-]/g, "");
    const { data: target } = await db.from("profiles").select("id, username").ilike("username", name).maybeSingle();
    if (!target) return { ready: true, profile: null, rows: [] as EvidenceRow[] };

    const { data: me } = await db.from("profiles").select("username").eq("id", ctx.userId).maybeSingle();
    const role = roles.some((r: any) => r.role === "owner") ? "owner" : "admin";
    // The database authorizes and records the request (granted or refused) before anything is read.
    const { openStaffAccess } = await import("./staffAccess.server");
    const { accessDeniedText } = await import("./staffAccess");
    const opened = await openStaffAccess(ctx.supabase, "message_review", target.id, `Message review (${data.scope}): @${target.username}`, data.reason);
    if (!opened.ok) throw new Error(accessDeniedText(opened.reason));
    const log = await db.from("staff_private_access_log").insert({ session_id: opened.session,
      staff_id: ctx.userId, staff_username: me?.username ?? null, staff_role: role,
      target_user_id: target.id, target_username: target.username, page: `message-evidence:${data.scope}`, reason: data.reason,
    });
    if (log.error) throw new Error("This review could not be recorded, so nothing was shown.");

    let q = db.from("message_evidence").select("*").or(`author_id.eq.${target.id},counterpart_id.eq.${target.id},actor_id.eq.${target.id}`)
      .order("created_at", { ascending: false }).limit(300);
    if (data.scope !== "all") q = q.eq("scope", data.scope);
    const res = await q;
    if (res.error) return { ready: false, profile: { id: target.id, username: target.username }, rows: [] as EvidenceRow[] };
    const ids = [...new Set((res.data ?? []).flatMap((r: any) => [r.actor_id, r.author_id, r.counterpart_id]).filter(Boolean))];
    const { data: people } = ids.length ? await db.from("profiles").select("id, username").in("id", ids) : { data: [] };
    const nameOf = new Map<string, string>((people ?? []).map((p: any) => [p.id, p.username]));
    const rows: EvidenceRow[] = (res.data ?? []).map((r: any) => ({
      id: r.id, scope: r.scope, event: r.event, message_id: r.message_id, created_at: r.created_at, message_created_at: r.message_created_at,
      actor: r.actor_id ? nameOf.get(r.actor_id) ?? null : null, author: r.author_id ? nameOf.get(r.author_id) ?? null : null,
      counterpart: r.counterpart_id ? nameOf.get(r.counterpart_id) ?? null : null, stream_id: r.stream_id,
      prev_content: r.prev_content, has_attachment: !!r.prev_attachment, reason: r.reason, report_id: r.report_id,
      retain_until: r.retain_until, legal_hold: !!r.legal_hold,
    }));
    return { ready: true, profile: { id: target.id, username: target.username }, rows };
  });
