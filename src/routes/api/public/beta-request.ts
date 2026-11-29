import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { verifyTurnstileToken, hashIp } from "@/lib/turnstile.server";
import { recordBetaRequest } from "@/lib/betaRequestSecurity";

const schema = z.object({
  email: z.string().email().max(255),
  name: z.string().max(100).optional(),
  role: z.enum(["buyer", "seller", "host", "both"]).default("buyer"),
  message: z.string().max(1000).optional(),
  turnstileToken: z.string().min(1).max(4096),
});

function getClientIp(request: Request): string {
  const headers = request.headers;
  return (
    headers.get("cf-connecting-ip") ||
    headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    headers.get("x-real-ip") ||
    "unknown"
  );
}

export const Route = createFileRoute("/api/public/beta-request")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let body: unknown;
        try {
          body = await request.json();
        } catch {
          return Response.json({ ok: false, error: "Invalid JSON body" }, { status: 400 });
        }

        const parsed = schema.safeParse(body);
        if (!parsed.success) {
          return Response.json(
            { ok: false, error: "Invalid input: " + parsed.error.issues.map((i) => i.message).join(", ") },
            { status: 400 },
          );
        }

        const { email, name, role, message, turnstileToken } = parsed.data;

        // Verify Turnstile
        const turnstile = await verifyTurnstileToken(turnstileToken, "beta_request");
        if (!turnstile.success) {
          return Response.json({ ok: false, error: "Turnstile verification failed. Please try again." }, { status: 403 });
        }

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const normalizedEmail = email.trim().toLowerCase();
        const ip = getClientIp(request);
        const ipHash = hashIp(ip);

        // Neither email existence nor throttling is disclosed. Keep the verification
        // boundary and both existing limits, with fixed responses and no PII logs.
        try {
          await recordBetaRequest(supabaseAdmin, {
            email: normalizedEmail, name: name?.trim() || null, role,
            message: message?.trim() || null, ip_hash: ipHash,
            user_agent: request.headers.get("user-agent") || null,
          });
          return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
        } catch {
          return Response.json({ ok: false, error: "Could not save your request. Please try again." }, { status: 503, headers: { "Cache-Control": "no-store" } });
        }
      },
    },
  },
});
