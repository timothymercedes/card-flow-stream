import { createStart } from "@tanstack/react-start";
import { attachSupabaseAuth } from "@/integrations/supabase/auth-attacher";
import { enforceActiveAccount } from "@/lib/securityAccount.server";
import { refusePreviewChanges } from "@/lib/previewReadOnly.server";

// Registers the client-side middleware that attaches the authenticated user's
// Supabase bearer token to every server-function RPC. Without this, any server
// function using `requireSupabaseAuth` rejects with a 401 Response.
export const startInstance = createStart(() => ({
  // refusePreviewChanges: a preview shares the live records, so only reads run there (never applies to the published site).
  functionMiddleware: [attachSupabaseAuth, enforceActiveAccount, refusePreviewChanges],
}));
