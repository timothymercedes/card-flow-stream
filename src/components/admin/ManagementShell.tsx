import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useRouterState } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft, ArrowLeftRight, BarChart3, ChevronsLeft, ChevronsRight, Clock, FileText, Flag, Gauge, GraduationCap, LayoutDashboard, LifeBuoy,
  Megaphone, Menu, Radio, Scale, Search, Settings, ShieldAlert, ShoppingBag, Tag, UserCog, Users, Wallet, type LucideIcon,
} from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { MGMT_GROUPS, activeTool, searchTools, visibleDepartments, type MgmtTool } from '@/lib/managementCenter';
import { STAFF_PORTAL_TITLE, staffTier } from '@/lib/staffPortal';
import { OpenShiftReminder } from './ShiftAttention';
import { StaffActivityReporter } from './StaffActivityReporter';
import { AdministrationBrand, AdministrationFavicon } from './AdministrationBrand';
import { AdministrationSignOut } from './AdministrationSignOut';
import { PageBack } from '@/components/NavigationBack';

const ICONS: Record<string, LucideIcon> = {
  dashboard: LayoutDashboard, reports: Flag, support: LifeBuoy, disputes: Scale, orders: ShoppingBag, members: Users, listings: Tag, live: Radio,
  trades: ArrowLeftRight, security: ShieldAlert, finance: Wallet, team: UserCog, promotions: Megaphone, content: FileText, performance: Gauge,
  settings: Settings, help: GraduationCap,
};
const COLLAPSE_KEY = 'pbl_mgmt_sidebar_collapsed';

/** A link to a management tool: a workspace of the main management page, or a tool's own page. */
export function ToolLink({ tool, className, children, onClick, current }: { tool: MgmtTool; className?: string; children: ReactNode; onClick?: () => void; current?: boolean }) {
  const search = tool.tab ? { tab: tool.tab } : tool.search;
  return <Link to={(tool.tab ? '/admin' : tool.to ?? '/admin') as never} {...(search ? { search: search as never } : {})} className={className} onClick={onClick} aria-current={current ? 'page' : undefined}>{children}</Link>;
}

/** The staff member's own roles, read once for the menu. The menu only decides what is offered; every tool checks access itself. */
export function useStaffRoles() {
  const { user } = useAuth();
  const q = useQuery({
    queryKey: ['my-staff-roles', user?.id], enabled: !!user, staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from('user_roles').select('role').eq('user_id', user!.id);
      if (error) throw error;
      return (data ?? []).map((r) => String(r.role));
    },
  });
  return { roles: q.data ?? [], ready: !user || q.isSuccess || q.isError };
}

/**
 * The Management Center frame around every Owner, Administrator, Moderator and Support page: a collapsible sidebar of
 * departments on desktop, a drawer on phones, a tool search, and the chosen department's own workspaces across the top.
 * The page below it is the chosen workspace alone, never a list of every tool.
 */
export function ManagementShell({ children }: { children: ReactNode }) {
  const { roles, ready } = useStaffRoles();
  const pathname = useRouterState({ select: (st) => st.location.pathname });
  const tab = useRouterState({ select: (st) => (st.location.search as { tab?: unknown }).tab });
  const departments = useMemo(() => visibleDepartments(roles), [roles]);
  const active = activeTool(pathname, { tab });
  const activeDept = active && departments.find((d) => d.key === active.department.key);
  const [collapsed, setCollapsed] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [words, setWords] = useState('');
  useEffect(() => { try { setCollapsed(localStorage.getItem(COLLAPSE_KEY) === '1'); } catch { /* private browsing */ } }, []);
  const toggle = () => setCollapsed((c) => { try { localStorage.setItem(COLLAPSE_KEY, c ? '0' : '1'); } catch { /* private browsing */ } return !c; });
  const tier = staffTier(roles);
  // The browser tab carries the confirmed portal name; until the role is known the page's own neutral title stays.
  const toolLabel = active?.tool.label;
  useEffect(() => {
    if (!tier) return;
    const portal = STAFF_PORTAL_TITLE[tier];
    document.title = toolLabel && toolLabel !== 'Dashboard' ? `${toolLabel} — ${portal} — PullBid Live` : `${portal} — PullBid Live`;
  }, [tier, toolLabel, pathname, tab]);
  // On a phone the workspaces scroll sideways; the chosen one is brought into view.
  const workspaces = useRef<HTMLElement>(null);
  useEffect(() => { workspaces.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: 'nearest', inline: 'center' }); }, [pathname, tab]);
  const found = searchTools(departments, words);

  const menu = (slim: boolean, close?: () => void) => (
    <div className="flex h-full min-h-0 flex-col">
      <div className={`flex items-center gap-2 border-b border-border px-3 py-4 ${slim ? 'justify-center' : ''}`}>
        {slim ? <span className="text-sm font-bold text-primary" aria-hidden="true">PB</span> : <AdministrationBrand label={tier ? STAFF_PORTAL_TITLE[tier] : null} />}
      </div>
      {!slim && (
        <div className="border-b border-border p-3">
          <label className="relative block">
            <span className="sr-only">Search management tools</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <input type="search" value={words} onChange={(e) => setWords(e.target.value)} placeholder="Search tools" className="h-11 w-full rounded-lg border border-border bg-background pl-9 pr-3 text-sm outline-hidden focus-visible:border-primary [&::-webkit-search-cancel-button]:hidden" />
          </label>
          {words.trim() && (
            <ul className="mt-2 max-h-64 space-y-1 overflow-y-auto" data-testid="mgmt-tool-results">
              {found.length === 0 && <li className="px-2 py-2 text-xs text-muted-foreground">No tool matches “{words.trim()}”.</li>}
              {found.map(({ department, tool }) => (
                <li key={tool.key}><ToolLink tool={tool} onClick={() => { setWords(''); close?.(); }} className="block rounded-lg px-2 py-2 text-sm hover:bg-primary/10">
                  <span className="font-semibold">{tool.label}</span><span className="block text-xs text-muted-foreground">{department.label}</span>
                </ToolLink></li>
              ))}
            </ul>
          )}
        </div>
      )}
      <nav aria-label="Management departments" className="min-h-0 flex-1 overflow-y-auto p-2">
        {!ready && <p role="status" className="px-2 py-3 text-xs text-muted-foreground">Loading…</p>}
        {MGMT_GROUPS.map((g) => {
          const list = departments.filter((d) => d.group === g.key);
          if (!list.length) return null;
          return (
            <div key={g.key} className="mb-3">
              {!slim && <p className="px-2 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{g.label}</p>}
              <ul className="space-y-0.5">
                {list.map((d) => {
                  const Icon = ICONS[d.key] ?? BarChart3, on = activeDept?.key === d.key, first = d.tools[0]!;
                  return (
                    <li key={d.key}><ToolLink tool={first} current={on} {...(close ? { onClick: close } : {})}
                      className={`flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors ${slim ? 'justify-center px-0' : ''} ${on ? 'bg-primary/15 text-primary' : 'text-foreground/85 hover:bg-foreground/5 hover:text-foreground'}`}>
                      <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
                      <span className={slim ? 'sr-only' : 'truncate'} title={d.label}>{d.label}</span>
                    </ToolLink></li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </nav>
      <div className="space-y-1 border-t border-border p-2 text-sm">
        {!slim && tier && <p className="px-3 py-1 text-xs text-muted-foreground">{STAFF_PORTAL_TITLE[tier]}</p>}
        <Link to="/admin/timesheet" {...(close ? { onClick: close } : {})} className={`flex min-h-11 items-center gap-3 rounded-lg px-3 hover:bg-foreground/5 ${slim ? 'justify-center px-0' : ''}`}><Clock className="h-[18px] w-[18px] shrink-0" aria-hidden="true" /><span className={slim ? 'sr-only' : ''}>My timesheet</span></Link>
        <Link to="/" className={`flex min-h-11 items-center gap-3 rounded-lg px-3 hover:bg-foreground/5 ${slim ? 'justify-center px-0' : ''}`}><ArrowLeft className="h-[18px] w-[18px] shrink-0" aria-hidden="true" /><span className={slim ? 'sr-only' : ''}>Public website</span></Link>
        {!slim && <AdministrationSignOut />}
      </div>
    </div>
  );

  return (
    <div className="administration-theme min-h-dvh bg-background text-foreground" data-testid="management-center">
      <AdministrationFavicon />
      <StaffActivityReporter />
      <aside className={`administration-sidebar fixed inset-y-0 left-0 z-30 hidden border-r border-border bg-background lg:block ${collapsed ? 'w-16' : 'w-64'}`} data-testid="mgmt-sidebar" data-collapsed={collapsed ? 'true' : 'false'}>
        {menu(collapsed)}
        <button type="button" onClick={toggle} aria-label={collapsed ? 'Expand the menu' : 'Collapse the menu'} aria-expanded={!collapsed}
          className="absolute -right-3 top-6 flex h-6 w-6 items-center justify-center rounded-full border border-border bg-background text-muted-foreground hover:text-primary">
          {collapsed ? <ChevronsRight className="h-3.5 w-3.5" aria-hidden="true" /> : <ChevronsLeft className="h-3.5 w-3.5" aria-hidden="true" />}
        </button>
      </aside>
      <Sheet open={drawer} onOpenChange={setDrawer}>
        <SheetContent side="left" className="administration-theme administration-sidebar w-80 max-w-[88vw] p-0">
          <SheetHeader className="sr-only"><SheetTitle>Management menu</SheetTitle></SheetHeader>
          {menu(false, () => setDrawer(false))}
        </SheetContent>
      </Sheet>
      <div className={`min-w-0 ${collapsed ? 'lg:pl-16' : 'lg:pl-64'}`}>
        <header className="sticky top-0 z-20 border-b border-border bg-background/95 backdrop-blur">
          <div className="flex min-h-14 items-center gap-3 px-4 lg:px-8">
            <button type="button" onClick={() => setDrawer(true)} aria-label="Open the management menu" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-border lg:hidden"><Menu className="h-5 w-5" aria-hidden="true" /></button>
            <p className="min-w-0 flex-1 truncate text-sm text-muted-foreground">
              {tier ? <span className="hidden sm:inline" data-testid="mgmt-portal-name">{STAFF_PORTAL_TITLE[tier]}</span> : <span className="hidden h-3 w-24 animate-pulse rounded bg-foreground/10 align-middle sm:inline-block" aria-hidden="true" />}
              {active && <><span className="hidden sm:inline"> / </span><span className="font-semibold text-foreground">{active.department.label}</span>{active.tool.label !== active.department.label && <> / {active.tool.label}</>}</>}
            </p>
            <span className="hidden shrink-0 text-xs text-muted-foreground md:block">Authorized personnel only</span>
          </div>
          {activeDept && activeDept.tools.length > 1 && (
            <nav aria-label={`${activeDept.label} workspaces`} className="no-scrollbar flex gap-1 overflow-x-auto border-t border-border px-4 lg:flex-wrap lg:px-8" data-testid="mgmt-workspaces" ref={workspaces}>
              {activeDept.tools.map((t) => {
                const on = t.key === active?.tool.key;
                return <ToolLink key={t.key} tool={t} current={on} className={`inline-flex min-h-11 shrink-0 items-center border-b-2 px-3 text-sm font-medium ${on ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>{t.label}</ToolLink>;
              })}
            </nav>
          )}
        </header>
        <OpenShiftReminder />
        <main id="main-content" className="mx-auto min-w-0 max-w-7xl px-0 pb-10">
          {active && (
            <div className="px-4 pt-5 lg:px-8" data-testid="mgmt-page-title">
              <p className="text-xl font-semibold tracking-tight lg:text-2xl">{active.tool.label === 'Dashboard' ? 'Dashboard' : active.tool.label}</p>
              <p className="mt-1 text-sm text-muted-foreground">{active.tool.about}</p>
            </div>
          )}
          <PageBack />
          <div className="min-w-0 overflow-x-auto">{children}</div>
        </main>
      </div>
    </div>
  );
}
