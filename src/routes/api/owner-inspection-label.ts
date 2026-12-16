import { createFileRoute } from "@tanstack/react-router";
export const Route = createFileRoute("/api/owner-inspection-label")({ server: { handlers: { GET: async ({ request }) => {
  const headers = { "Cache-Control": "private, no-store", "CDN-Cache-Control": "no-store", "Vary": "Authorization", "X-Content-Type-Options": "nosniff" };
  try {
    const { releaseOwnerInspectionLabel } = await import("@/lib/ownerSellerPreview.server");
    const bytes = await releaseOwnerInspectionLabel(request);
    return new Response(bytes, { headers: { ...headers, "Content-Type": "application/pdf", "Content-Disposition": 'inline; filename="authorized-test-usps-label.pdf"' } });
  } catch { return new Response("Authorized label unavailable", { status: 403, headers }); }
} } } });
