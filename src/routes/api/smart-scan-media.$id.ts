import { createFileRoute } from "@tanstack/react-router";

// Private Smart Scan bytes are authorized again on every request. No signed or public URLs exist.
export const Route = createFileRoute("/api/smart-scan-media/$id")({
  server: { handlers: { GET: async ({ request, params }) => {
    const version = new URL(request.url).searchParams.get("version") ?? "derivative";
    const { releaseSmartScanMedia } = await import("@/lib/smartScan.server");
    const file = await releaseSmartScanMedia(request, params.id, version).catch(() => null);
    if (!file) return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
    return new Response(file, { headers: {
      "Content-Type": "image/jpeg", "Cache-Control": "private, no-store, max-age=0", "CDN-Cache-Control": "no-store",
      "Vary": "Authorization", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox",
    } });
  } } },
});
