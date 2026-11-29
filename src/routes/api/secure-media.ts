import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/secure-media")({
  server: { handlers: { POST: async ({ request }) => {
    const { serveSecurityMedia } = await import("@/lib/securityMedia.server");
    return serveSecurityMedia(request);
  } } },
});