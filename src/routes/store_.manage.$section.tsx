import { createFileRoute } from '@tanstack/react-router';
import { SellerHub } from '@/components/SellerHub';
export const Route = createFileRoute('/store_/manage/$section')({
  validateSearch: (s: Record<string, unknown>): { tab?: string; order?: string; show?: string; q?: string; page?: number; src?: string; sort?: string } => ({ ...(typeof s['tab'] === 'string' ? { tab: s['tab'] } : {}), ...(typeof s['order'] === 'string' ? { order: s['order'] } : {}), ...(typeof s['show'] === 'string' ? { show: s['show'] } : {}), ...(typeof s['q'] === 'string' ? { q: s['q'].slice(0,100) } : {}), ...(typeof s['page'] === 'number' ? { page: s['page'] } : {}), ...(typeof s['src'] === 'string' ? { src: s['src'] } : {}), ...(typeof s['sort'] === 'string' ? { sort: s['sort'] } : {}) }),
  head: () => ({ meta: [{ title: 'Seller Management — PullBid Live' }, { name: 'description', content: 'Manage your own listings, orders, performance, shipping and live shows.' }, { property: 'og:title', content: 'Seller Management — PullBid Live' }, { property: 'og:description', content: 'Your seller business, organized in dedicated management pages.' }, { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary' }] }),
  component: SellerManagementPage,
});
function SellerManagementPage() { const { section } = Route.useParams(); return <SellerHub initialSection={section} />; }
