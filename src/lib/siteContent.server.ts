// Company website content on the server: visitors read the published copy; only the Owner reads or changes drafts and versions.
// The database repeats the Owner check on every step and keeps the permanent version list and change history.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { DEFAULT_SITE_CONTENT, normalizeSiteContent, sameContent, type SiteContent } from "./siteContent";

const db = supabaseAdmin as any;
const missing = (e: { code?: string; message?: string } | null) => !!e && (e.code === "PGRST202" || e.code === "42883" || /could not find the function|does not exist/i.test(e.message ?? ""));
function storageHost(): string | undefined { try { return new URL(process.env["SUPABASE_URL"] ?? "").hostname; } catch { return undefined; } }
async function isOwner(userId: string): Promise<boolean> {
  const r = await db.from("user_roles").select("role").eq("user_id", userId).eq("role", "owner");
  return !r.error && (r.data ?? []).length > 0;
}
const refusal = (e: { message?: string }) => (/SITE_CONTENT_OWNER_ONLY/.test(e.message ?? "") ? "Owner access required." : /TOO_LARGE/.test(e.message ?? "") ? "This content is too long to save. Shorten the longest page and try again." : /VERSION_NOT_FOUND/.test(e.message ?? "") ? "That version could not be found." : "The change could not be saved. Please try again.");

export type PublicSiteContent = { content: SiteContent; version: number | null; publishedAt: string | null };
/** What every visitor sees. Before the first publish, or if the record cannot be read, the approved built-in text is shown. */
export async function publicSiteContent(): Promise<PublicSiteContent> {
  const r = await db.rpc("site_content_public");
  const row = (r.error ? null : r.data) as { content?: unknown; version?: number | null; published_at?: string | null } | null;
  if (r.error && !missing(r.error)) console.error("site content read", r.error.message);
  return row?.content ? { content: normalizeSiteContent(row.content, storageHost()), version: row.version ?? null, publishedAt: row.published_at ?? null } : { content: DEFAULT_SITE_CONTENT, version: null, publishedAt: null };
}

export type EditorState = { owner: boolean; installed: boolean; published: SiteContent; publishedVersion: number | null; publishedAt: string | null; draft: SiteContent | null; draftUpdatedAt: string | null;
  versions: { version: number; publishedAt: string; note: string | null; restoredFrom: number | null }[]; events: { id: number; action: string; version: number | null; at: string }[] };
const EMPTY: Omit<EditorState, "owner" | "installed"> = { published: DEFAULT_SITE_CONTENT, publishedVersion: null, publishedAt: null, draft: null, draftUpdatedAt: null, versions: [], events: [] };

export async function editorState(actor: string): Promise<EditorState> {
  if (!(await isOwner(actor))) return { owner: false, installed: false, ...EMPTY };
  const r = await db.rpc("site_content_read", { _actor: actor });
  if (r.error) { if (!missing(r.error)) throw new Error(refusal(r.error)); return { owner: true, installed: false, ...EMPTY }; }
  const d = (r.data ?? {}) as Record<string, any>, host = storageHost();
  return { owner: true, installed: true, published: d["published"] ? normalizeSiteContent(d["published"], host) : DEFAULT_SITE_CONTENT, publishedVersion: d["published_version"] ?? null, publishedAt: d["published_at"] ?? null,
    draft: d["draft"] ? normalizeSiteContent(d["draft"], host) : null, draftUpdatedAt: d["draft_updated_at"] ?? null,
    versions: ((d["versions"] ?? []) as any[]).map((v) => ({ version: Number(v.version), publishedAt: String(v.published_at), note: (v.note ?? null) as string | null, restoredFrom: v.restored_from == null ? null : Number(v.restored_from) })),
    events: ((d["events"] ?? []) as any[]).map((e) => ({ id: Number(e.id), action: String(e.action), version: e.version == null ? null : Number(e.version), at: String(e.created_at) })) };
}

async function step(actor: string, fn: string, args: Record<string, unknown>) {
  if (!(await isOwner(actor))) throw new Error("Owner access required.");
  const r = await db.rpc(fn, { _actor: actor, ...args });
  if (r.error) { console.error(fn, r.error.message); throw new Error(missing(r.error) ? "The website editor's records have not been added yet." : refusal(r.error)); }
  return r.data;
}
/** Every save passes the same checks as the public page: unsafe links, unknown fields and hidden legal links never reach the record. */
export const saveDraft = (actor: string, raw: unknown) => step(actor, "site_content_save_draft", { _content: normalizeSiteContent(raw, storageHost()) });
export const resetDraft = (actor: string) => step(actor, "site_content_reset_draft", {});
export async function publishContent(actor: string, raw: unknown, note?: string) {
  const content = normalizeSiteContent(raw, storageHost());
  const now = await publicSiteContent();
  if (now.version !== null && sameContent(now.content, content)) throw new Error("Nothing has changed since the last published version.");
  return step(actor, "site_content_publish", { _content: content, _note: note ?? null });
}
export const restoreVersion = (actor: string, version: number) => step(actor, "site_content_restore", { _version: version });
export async function versionContent(actor: string, version: number): Promise<SiteContent> { return normalizeSiteContent(await step(actor, "site_content_version", { _version: version }), storageHost()); }
