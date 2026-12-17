import { createFileRoute } from '@tanstack/react-router';
import { AppShell } from '@/components/AppShell';
import { StaffCodeGate } from '@/components/security/StaffCodeGate';
import { PbHubOwnerPanel } from '@/components/PbHubOwnerPanel';
export const Route = createFileRoute('/admin_/owner/pb-hub')({ head: () => ({ meta: [
  { title: 'PB Store Phase 2 — Owner | PullBid Live' }, { name: 'description', content: 'Private PB Store inventory and Phase 2 activation management.' },
  { property: 'og:title', content: 'PB Store Phase 2 — Owner' }, { property: 'og:description', content: 'Owner-only PB Store launch management.' }, { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary' }, { name: 'robots', content: 'noindex,nofollow' },
]}), component: OwnerHub });
function OwnerHub() { return <AppShell><StaffCodeGate><PbHubOwnerPanel /></StaffCodeGate></AppShell>; }
