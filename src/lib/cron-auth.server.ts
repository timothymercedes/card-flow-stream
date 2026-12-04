// Shared scheduled-job authentication for /api/public/hooks/* endpoints.
// Accepts the managed scheduler's `Authorization: Bearer` credential
// (LOVABLE_CRON_SECRET, or LOVABLE_CRON_SECRET_PREVIOUS during rotation) and
// the legacy `x-cron-secret` header (CRON_SECRET). Comparisons are constant
// time over SHA-256 digests. Credentials are never logged or echoed.
// Returns a Response when the request must be refused, otherwise null.
import { createHash, timingSafeEqual } from "node:crypto";

function digest(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

function matches(provided: string, expected: string | undefined): boolean {
  if (!provided || !expected) return false;
  return timingSafeEqual(digest(provided), digest(expected));
}

function json(status: number, error: string): Response {
  return new Response(JSON.stringify({ error }), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

export function requireCronSecret(request: Request): Response | null {
  // Blank values count as not configured, so an empty setting can never match.
  const managed = process.env["LOVABLE_CRON_SECRET"] || undefined;
  const managedPrevious = process.env["LOVABLE_CRON_SECRET_PREVIOUS"] || undefined;
  const legacy = process.env["CRON_SECRET"] || undefined;

  if (!managed && !legacy) return json(500, "Server configuration error");

  const bearer = /^Bearer ([^\s,]+)$/.exec(request.headers.get("authorization") ?? "")?.[1];
  if (bearer) {
    // Evaluate every candidate so timing does not reveal which one matched.
    const ok = [matches(bearer, managed), matches(bearer, managedPrevious), matches(bearer, legacy)];
    if (ok.includes(true)) return null;
  }

  const header = request.headers.get("x-cron-secret");
  if (header) {
    const ok = [matches(header, legacy), matches(header, managed)];
    if (ok.includes(true)) return null;
  }

  return json(401, "unauthorized");
}

export async function authenticateCronRequest(request: Request): Promise<Response | null> {
  return requireCronSecret(request);
}
