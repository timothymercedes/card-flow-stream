import { createFileRoute } from '@tanstack/react-router';

export const Route = createFileRoute('/api/page-wallpaper')({
  server: { handlers: { GET: async ({ request }) => (await import('@/lib/pageWallpaper.server')).servePageWallpaper(request) } },
});
