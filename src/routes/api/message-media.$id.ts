import { createFileRoute } from "@tanstack/react-router";

// Message attachments: every request re-checks the signed-in caller against the conversation (or the public
// live comment), blocks included, then verifies the file's real contents before streaming. No public or signed links.
export const Route = createFileRoute("/api/message-media/$id")({
  server: { handlers: { GET: async ({ request, params }) => {
    const notFound = () => new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
    if (!/^[0-9a-f-]{36}$/i.test(params.id)) return notFound();
    const asked = new URL(request.url).searchParams.get("scope");
    const scope = asked === "live" || asked === "group" || asked === "group-picture" ? asked : "dm";
    const [{ supabaseAdmin }, { authorizeMessageMedia }, { sniffMatches }] = await Promise.all([
      import("@/integrations/supabase/client.server"), import("@/lib/commNotify.server"), import("@/lib/messaging"),
    ]);
    const header = request.headers.get("authorization") ?? "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : "";
    let viewer: string | null = null;
    if (token && !token.startsWith("sb_")) {
      const { data, error } = await supabaseAdmin.auth.getUser(token);
      viewer = error ? null : data.user?.id ?? null;
    }
    if (scope !== "live") {
      const { betaAccountAllowed } = await import("@/lib/betaAccess.server");
      if (!await betaAccountAllowed(request)) return notFound();
    }
    const item = await authorizeMessageMedia(viewer, scope, params.id);
    if (!item) return notFound();
    const file = await supabaseAdmin.storage.from("message-attachments").download(item.path);
    if (file.error || !file.data) return notFound();
    const bytes = new Uint8Array(await file.data.arrayBuffer());
    // Refuse anything whose contents do not match the type it claims (renamed executables, scripts, HTML).
    if (!sniffMatches(item.mime, bytes.subarray(0, 16))) return new Response("Unsupported file", { status: 415, headers: { "Cache-Control": "no-store" } });
    const fresh=await authorizeMessageMedia(viewer,scope,params.id);
    if(!fresh||fresh.path!==item.path)return notFound();
    const inline = /^(image|video|audio)\//.test(item.mime);
    const safeName = (item.name || "attachment").replace(/[^\w.\- ]+/g, "_").slice(0, 80);
    return new Response(bytes, { headers: {
      "Content-Type": item.mime,
      "Content-Length": String(bytes.byteLength),
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${safeName}"`,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cache-Control": "private, no-store", "CDN-Cache-Control":"no-store", "Vary":"Authorization",
    } });
  } } },
});
