import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { assertStaffCodeUnlocked } from "./staffCode.server";
import { editorState, publicSiteContent, publishContent, resetDraft, restoreVersion, saveDraft, versionContent } from "./siteContent.server";

const content = z.record(z.string(), z.unknown());

/** Public: the published company content (footer, company pages, announcement). Never a draft. */
export const getSiteContentFn = createServerFn({ method: "GET" }).handler(async () => publicSiteContent());

// Everything below is the Owner's alone, behind the personal staff code; the database repeats the Owner check.
export const getSiteEditorFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => { await assertStaffCodeUnlocked(context.supabase); return editorState(context.userId); });
export const saveSiteDraftFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ content }).parse(d))
  .handler(async ({ data, context }) => { await assertStaffCodeUnlocked(context.supabase); await saveDraft(context.userId, data.content); return editorState(context.userId); });
export const resetSiteDraftFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => { await assertStaffCodeUnlocked(context.supabase); await resetDraft(context.userId); return editorState(context.userId); });
export const publishSiteContentFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ content, note: z.string().max(200).optional() }).parse(d))
  .handler(async ({ data, context }) => { await assertStaffCodeUnlocked(context.supabase); await publishContent(context.userId, data.content, data.note); return editorState(context.userId); });
export const restoreSiteVersionFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ version: z.number().int().positive() }).parse(d))
  .handler(async ({ data, context }) => { await assertStaffCodeUnlocked(context.supabase); await restoreVersion(context.userId, data.version); return editorState(context.userId); });
export const getSiteVersionFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ version: z.number().int().positive() }).parse(d))
  .handler(async ({ data, context }) => { await assertStaffCodeUnlocked(context.supabase); return versionContent(context.userId, data.version); });
