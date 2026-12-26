import { PagedRecords } from '@/components/admin/ManagementKit';
import { createFileRoute, Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { reviewVehicle } from '@/lib/vehicleReview';
import { Car } from 'lucide-react';
import { VehicleMarketplaceControl } from '@/components/VehicleMarketplaceControl';

export const Route = createFileRoute('/admin/vehicles')({
  head: () => ({ meta: [
    { title: 'Vehicle Listing Review — PullBid Live Admin' },
    { name: 'description', content: 'Review vehicle listings for VIN privacy, odometer disclosure and off-platform risk.' },
    { property: 'og:title', content: 'Vehicle Listing Review — PullBid Live Admin' },
    { property: 'og:description', content: 'Compliance queue for automotive listings.' },
    { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary' },
  ] }),
  component: VehicleReview,
});

function VehicleReview() {
  const { user, loading: authLoading } = useAuth();
  const [onlyFlagged, setOnlyFlagged] = useState(true);
  const role = useQuery({ queryKey: ['admin-vehicles-role', user?.id], enabled: !!user, queryFn: async () => {
    const { data } = await supabase.from('user_roles').select('role').eq('user_id', user!.id);
    return (data ?? []).some(r => ['owner', 'admin', 'moderator'].includes(String(r.role)));
  } });
  const list = useQuery({ queryKey: ['admin-vehicles'], enabled: !!role.data, queryFn: async () => {
    const { data, error } = await supabase.from('listings').select('id, title, description, product_details, auction_status, created_at').eq('department', 'automotive').order('created_at', { ascending: false }).limit(200);
    if (error) throw error;
    return (data ?? []).map(l => ({ ...l, flags: reviewVehicle({ ...l, product_details: l.product_details as Record<string, string> }) }));
  } });
  if (authLoading) return <AppShell><p className="p-6 text-sm text-muted-foreground">Checking access…</p></AppShell>;
  if (!user) return <AppShell><div className="p-8 text-center"><h1 className="text-lg font-bold">Sign in required</h1><p className="mt-1 text-sm text-muted-foreground">Please sign in with an administrator account to review vehicle listings.</p><Link to="/auth" search={{ returnTo: "/admin/vehicles" }} className="mt-4 inline-block rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground">Sign in</Link></div></AppShell>;
  if (role.isLoading) return <AppShell><p className="p-6 text-sm text-muted-foreground">Verifying permissions…</p></AppShell>;
  if (!role.data) return <AppShell><div className="p-8 text-center"><h1 className="text-lg font-bold">Access denied</h1><p className="mt-1 text-sm text-muted-foreground">This review queue is restricted to authorized administrators.</p><Link to="/" className="mt-4 inline-block text-sm text-primary">Go home</Link></div></AppShell>;
  const rows = (list.data ?? []).filter(r => !onlyFlagged || r.flags.length);
  return <AppShell><div className="mx-auto max-w-4xl space-y-4 p-4">
    <div className="pb-hero flex items-center gap-3 p-4 sm:p-5"><span aria-hidden="true" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-highlight/12 text-highlight ring-1 ring-highlight/30"><Car className="h-6 w-6" /></span><h1 className="text-2xl font-black leading-tight tracking-tight sm:text-3xl">Vehicle listing review</h1></div>
    <VehicleMarketplaceControl userId={user.id} />
    <p className="text-xs text-muted-foreground">Automatic checks for VIN privacy, mileage and odometer disclosure, title status and off-platform payment risk. Take action from the listing page or the Reports tab.</p>
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={onlyFlagged} onChange={e => setOnlyFlagged(e.target.checked)}/>Only listings with issues</label>
    {list.isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
    {list.isError && <p role="alert" className="text-sm text-destructive">Couldn't load vehicle listings.</p>}
    {list.data && !rows.length && <p className="text-sm text-muted-foreground">No vehicle listings {onlyFlagged ? 'need attention' : 'yet'}.</p>}
    <PagedRecords rows={rows} as="div" label="listings">{(page) => page.map(r => <div key={r.id} className="rounded-xl border border-border p-3">
      <div className="flex items-start justify-between gap-2"><div className="min-w-0"><p className="truncate font-semibold">{r.title}</p><p className="text-xs text-muted-foreground">{r.auction_status} · {new Date(r.created_at).toLocaleDateString()} · VIN shown: {(r.product_details as Record<string,string>)?.vin_masked || 'none'}</p></div>
      <Link to="/market/$id" params={{ id: r.id }} className="shrink-0 text-sm font-semibold text-primary">Open</Link></div>
      {r.flags.length ? <ul className="mt-2 space-y-1">{r.flags.map((f, i) => <li key={i} className={`text-xs ${f.level === 'block' ? 'text-destructive' : 'text-muted-foreground'}`}>{f.level === 'block' ? '⛔' : '⚠️'} {f.text}</li>)}</ul> : <p className="mt-2 text-xs text-muted-foreground">✓ No issues found</p>}
    </div>)}</PagedRecords>
  </div></AppShell>;
}
