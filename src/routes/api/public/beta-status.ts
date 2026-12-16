import { createFileRoute } from "@tanstack/react-router";
import { readBetaClaim } from "@/server/betaToken.server";

// Answers only yes or no. Access comes from a signed beta cookie, or — for staff — from the caller's
// verified sign-in plus the roles table; nothing the browser claims about its own role is read.
export const Route = createFileRoute("/api/public/beta-status")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const json = (ok: boolean) => new Response(JSON.stringify({ ok }), { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const config = await supabaseAdmin.from("beta_runtime_config").select("enabled").eq("id", true).maybeSingle();
        if (!config.error && config.data?.enabled === false) return json(true);
        if (request.headers.get("authorization")) {
          const { betaAccountAllowed } = await import("@/lib/betaAccess.server");
          return json(await betaAccountAllowed(request));
        }
        // Anonymous admission may show the sign-in screen; it never grants database access.
        const claim = await readBetaClaim(request);
        if (claim?.via === "password") return json(true);
        if (claim?.via === "code" && claim.inviteId) {
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const { data } = await supabaseAdmin.from("beta_invites").select("active").eq("id", claim.inviteId).maybeSingle();
          return json(data?.active === true);
        }
        return json(false);
      },
    },
  },
});
