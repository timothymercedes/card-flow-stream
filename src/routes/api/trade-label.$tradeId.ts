import { createFileRoute } from "@tanstack/react-router";

// The original carrier label of the caller's own side of a PB Trade, unchanged. The trader is checked on every request; this never buys postage.
export const Route = createFileRoute("/api/trade-label/$tradeId")({
  server: { handlers: { GET: async ({ request, params }) => {
    const headers = { "Cache-Control": "private, no-store, max-age=0", "CDN-Cache-Control": "no-store", "Vary": "Authorization", "X-Content-Type-Options": "nosniff" };
    try {
      const { releaseTradeLabel } = await import("@/lib/shippingLabelFile.server");
      const file = await releaseTradeLabel(request, params.tradeId);
      if (!file.ok) return new Response(file.error, { status: file.status, headers: { ...headers, "Content-Type": "text/plain; charset=utf-8" } });
      const how = new URL(request.url).searchParams.get("download") === "1" ? "attachment" : "inline";
      return new Response(file.bytes, { headers: { ...headers, "Content-Type": file.type, "Content-Length": String(file.bytes.byteLength), "Content-Disposition": `${how}; filename="${file.name}"`, "X-Label-File-Name": file.name } });
    } catch (e) {
      console.error("label release failed", e instanceof Error ? e.message : e);
      return new Response("The label could not be opened right now. Nothing was bought. Please try again.", { status: 500, headers: { ...headers, "Content-Type": "text/plain; charset=utf-8" } });
    }
  } } },
});
