import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { postEditInput } from "./postEdit";
import { saveOwnPostEdit, type EditDb } from "./postEdit.server";

/** The author's edit to their own published post, saved and confirmed in a single request. */
export const saveOwnPost = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => postEditInput.parse(input))
  .handler(async ({ data, context }) => saveOwnPostEdit(context.supabase as unknown as EditDb, context.userId, data));
