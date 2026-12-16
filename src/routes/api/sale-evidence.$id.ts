import { createFileRoute } from "@tanstack/react-router";

// Private evidence bytes: the caller is re-checked on every request (buyer or seller of that order, or staff).
// There are no public or reusable links; everyone else gets "Not found".
export const Route = createFileRoute("/api/sale-evidence/$id")({
  server: { handlers: { GET: async ({ request, params }) => {
    const s = await import("@/lib/saleEvidence.server");
    const file = await s.releaseEvidence(await s.evidenceViewer(request), params.id);
    if (!file || !await s.evidenceViewer(request)) return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
    return new Response(file.data, { headers: { "Content-Type": file.contentType, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
  } } },
});
