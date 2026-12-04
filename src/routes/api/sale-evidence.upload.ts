import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

const Meta = z.object({
  orderId: z.string().uuid(),
  kind: z.enum(["photo", "video"]),
  source: z.enum(["manual_f8", "manual_voice", "manual_touch", "auto_backup", "auto_clip"]),
  capturedAt: z.string().datetime(),
  durationMs: z.coerce.number().int().min(0).max(60_000).nullable(),
  flags: z.array(z.enum(["blank", "frozen"])).max(2),
});
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

// The seller's browser sends the capture here; the server alone decides whether it becomes evidence.
export const Route = createFileRoute("/api/sale-evidence/upload")({
  server: { handlers: { POST: async ({ request }) => {
    const s = await import("@/lib/saleEvidence.server");
    const sellerId = await s.evidenceViewer(request);
    if (!sellerId) return json({ ok: false, reason: "sign_in_required" }, 401);
    const h = request.headers;
    const meta = Meta.safeParse({
      orderId: h.get("x-order-id"), kind: h.get("x-kind"), source: h.get("x-source"), capturedAt: h.get("x-captured-at"),
      durationMs: h.get("x-duration-ms") || null, flags: (h.get("x-flags") ?? "").split(",").filter(Boolean),
    });
    if (!meta.success || (meta.data.kind === "video") !== (meta.data.source === "auto_clip")) return json({ ok: false, reason: "bad_request" }, 400);
    const declared = Number(h.get("content-length") ?? 0);
    if (declared > 12 * 1024 * 1024 + 1024) return json({ ok: false, reason: "too_large" }, 413);
    const bytes = new Uint8Array(await request.arrayBuffer());
    const result = await s.storeEvidence({ sellerId, ...meta.data, bytes });
    return json(result, result.ok ? 200 : result.reason === "not_order_seller" || result.reason === "order_not_found" ? 403 : 422);
  } } },
});
