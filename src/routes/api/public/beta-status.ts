import { createFileRoute } from "@tanstack/react-router";
import { readBetaClaim } from "@/server/betaToken.server";

// Answers only yes or no. Access comes from a signed beta cookie, or — for staff — from the caller's
// verified sign-in plus the roles table; nothing the browser claims about its own role is read.
export const Route = createFileRoute("/api/public/beta-status")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const json = (ok: boolean) => new Response(JSON.stringify({ ok }), { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
        const claim = await readBetaClaim(request);
        if (claim?.via === "password") return json(true);
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        if (claim?.via === "code" && claim.inviteId) {
          const { data } = await supabaseAdmin.from("beta_invites").select("active").eq("id", claim.inviteId).maybeSingle();
          if (data?.active) return json(true);
        }
        const { staffPassesBeta } = await import("@/lib/betaStaffAccess.server");
        return json(await staffPassesBeta(request, supabaseAdmin as unknown as Parameters<typeof staffPassesBeta>[1]));
      },
    },
  },
});
