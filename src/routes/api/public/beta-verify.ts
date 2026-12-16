import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { signBetaCookie } from "@/server/betaToken.server";

const admissionInput = z.object({ password: z.string().max(256).optional(), code: z.string().max(64).optional() }).strict();


export const Route = createFileRoute("/api/public/beta-verify")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let body: z.infer<typeof admissionInput>;
        try {
          body = admissionInput.parse(await request.json());
        } catch {
          return new Response("Bad request", { status: 400 });
        }
        const password = (body.password || "").trim();
        const code = (body.code || "").trim().toUpperCase();
        const expected = process.env["BETA_PASSWORD"] || "";

        // Password path
        if (password && expected && password === expected) {
          return new Response(JSON.stringify({ ok: true, via: "password" }), {
            status: 200,
            headers: {
              "Content-Type": "application/json",
              "Set-Cookie": (await signBetaCookie({ via: "password" })) ?? "",
            },
          });
        }

        // One conditional database update decides capacity and redemption atomically.
        // A code at its limit cannot be re-used for another browser or account.
        if (code) {
          const { data: inviteId, error } = await supabaseAdmin.rpc("redeem_beta_invite", { _code: code });
          if (!error && inviteId) {
            return new Response(JSON.stringify({ ok: true, via: "code" }), {
              status: 200,
              headers: {
                "Content-Type": "application/json",
                "Set-Cookie": (await signBetaCookie({ via: "code", inviteId })) ?? "",
              },
            });
          }
        }

        return new Response(JSON.stringify({ ok: false, error: "Invalid password or invite code" }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        });
      },
    },
  },
});
