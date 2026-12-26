import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate, useRouterState } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import {
  Store, Pencil, X,
  ArrowLeft, ChevronDown, ChevronRight, ChevronsLeft, ChevronsRight, Clock, Gem, LayoutDashboard, Menu, Settings, ShieldAlert, ShoppingBag, Star, UserCog, Users, Wallet, type LucideIcon,
} from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { MGMT_GROUPS, activeTool, groupLabel, visibleDepartments, visibleTools, type MgmtGroup, type MgmtTool } from '@/lib/managementCenter';
import { movePin, togglePin, visitTool } from '@/lib/managementShortcuts';
import { ManagementSearch } from './ManagementSearch';
import { useMgmtShortcuts } from './useMgmtShortcuts';
import { STAFF_PORTAL_TITLE, staffTier } from '@/lib/staffPortal';
import { OpenShiftReminder } from './ShiftAttention';
import { StaffActivityReporter } from './StaffActivityReporter';
import { AdministrationBrand, AdministrationFavicon } from './AdministrationBrand';
import { AdministrationSignOut } from './AdministrationSignOut';
import { ManagementAttention } from './ManagementAttention';
import { useManagementAttention } from '@/hooks/useManagementAttention';
import { attentionForTools, attentionTotal } from '@/lib/managementAttention';
import { PageBack } from '@/components/NavigationBack';

const ICONS: Record<MgmtGroup, LucideIcon> = { overview: LayoutDashboard, finance: Wallet, members: Users, commerce: ShoppingBag, founders: Gem, team: UserCog, safety: ShieldAlert, settings: Settings };
const COLLAPSE_KEY = 'pbl_mgmt_sidebar_collapsed', OPEN_KEY = 'pbl_mgmt_open_categories';

/** A link to a management tool: a workspace of the main management page, or a tool's own page. */
export function ToolLink({ tool, className, children, onClick, current }: { tool: MgmtTool; className?: string; children: ReactNode; onClick?: () => void; current?: boolean }) {
  const search = tool.tab ? { ...tool.search, tab: tool.tab } : tool.search;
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
 * The Management Center frame around every Owner, Administrator, Moderator and Support page. Both portals share it: eight
 * expandable categories in a collapsible sidebar (a drawer on phones), one search for tools and records, the staff
 * member's own Quick Access shortcuts, and a clear path back. Each role is offered only its own tools.
 */
export function ManagementShell({ children }: { children: ReactNode }) {
  const { roles, ready } = useStaffRoles();
  const attention = useManagementAttention();
  const badge = (tools: readonly MgmtTool[]) => { const selected = attentionForTools(attention.items, tools, roles); if (!selected.length) return null; const n = attentionTotal(selected); return n === 0 ? null : <span className="ml-auto shrink-0 rounded-full bg-primary px-2 py-0.5 text-xs tabular-nums text-primary-foreground">{n ?? '—'}</span>; };
  const pathname = useRouterState({ select: (st) => st.location.pathname });
  const tab = useRouterState({ select: (st) => (st.location.search as { tab?: unknown }).tab });
  const departments = useMemo(() => visibleDepartments(roles), [roles]);
  const offered = useMemo(() => visibleTools(roles), [roles]);
  const active = activeTool(pathname, { tab });
  const activeDept = active && departments.find((d) => d.key === active.department.key);
  const [collapsed, setCollapsed] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [editPins, setEditPins] = useState(false);
  const [openCats, setOpenCats] = useState<string[]>([]);
  const [shortcuts, updateShortcuts] = useMgmtShortcuts();
  const navigate = useNavigate();
  useEffect(() => { try { setCollapsed(localStorage.getItem(COLLAPSE_KEY) === '1'); const o = JSON.parse(localStorage.getItem(OPEN_KEY) ?? '[]'); if (Array.isArray(o)) setOpenCats(o.filter((x) => typeof x === 'string')); } catch { /* private browsing */ } }, []);
  const toggle = () => setCollapsed((c) => { try { localStorage.setItem(COLLAPSE_KEY, c ? '0' : '1'); } catch { /* private browsing */ } return !c; });
  const toggleCat = (key: string) => setOpenCats((list) => { const next = list.includes(key) ? list.filter((k) => k !== key) : [...list, key]; try { localStorage.setItem(OPEN_KEY, JSON.stringify(next)); } catch { /* private browsing */ } return next; });
  const tier = staffTier(roles);
  // The browser tab carries the confirmed portal name; until the role is known the page's own neutral title stays.
  const toolLabel = active?.tool.label, toolKey = active?.tool.key;
  useEffect(() => {
    if (!tier) return;
    const portal = STAFF_PORTAL_TITLE[tier];
    document.title = toolLabel && toolLabel !== 'Dashboard' ? `${toolLabel} — ${portal} — PullBid Live` : `${portal} — PullBid Live`;
  }, [tier, toolLabel, pathname, tab]);
  // Recently visited: the tool is noted once the role is known to be offered it.
  const offeredActive = !!toolKey && offered.has(toolKey);
  useEffect(() => { if (toolKey && offeredActive && toolKey !== 'dashboard') updateShortcuts((s) => visitTool(s, toolKey)); }, [toolKey, offeredActive, updateShortcuts]);
  const pins = shortcuts.pins.flatMap((k) => { const t = offered.get(k); return t ? [t] : []; });
  const pinned = !!toolKey && shortcuts.pins.includes(toolKey);
  const siblings = activeDept?.tools ?? [];

  const menu = (slim: boolean, close?: () => void) => (
    <div className="flex h-full min-h-0 flex-col">
      <div className={`flex items-center gap-2 border-b border-border px-3 py-4 ${slim ? 'justify-center' : ''}`}>
        {slim ? <span className="text-sm font-bold text-primary" aria-hidden="true">PB</span> : <AdministrationBrand label={tier ? STAFF_PORTAL_TITLE[tier] : null} />}
      </div>
      <nav aria-label="Management categories" className="min-h-0 flex-1 overflow-y-auto p-2">
        {!ready && <p role="status" className="px-2 py-3 text-xs text-muted-foreground">Loading…</p>}
        {!slim && pins.length > 0 && (
          <div className="mb-2 border-b border-border pb-2" data-testid="mgmt-quick-access">
            <p className="px-2 pb-1 pt-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Quick Access</p>
            <ul>{pins.map(({ tool }) => <li key={tool.key}><ToolLink tool={tool} current={tool.key === toolKey} {...(close ? { onClick: close } : {})} className={`flex min-h-10 items-center gap-2 rounded-lg px-3 text-sm ${tool.key === toolKey ? 'bg-primary/15 text-primary' : 'text-foreground/85 hover:bg-foreground/5'}`}><Star className="h-3.5 w-3.5 shrink-0 fill-current text-primary" aria-hidden="true" /><span className="truncate">{tool.label}</span></ToolLink></li>)}</ul>
          </div>
        )}
        <ul className="space-y-0.5">
          {MGMT_GROUPS.map((g) => {
            const list = departments.filter((d) => d.group === g.key);
            if (!list.length) return null;
            const Icon = ICONS[g.key], on = activeDept?.group === g.key, tools = list.flatMap((d) => d.tools), single = tools.length === 1 ? tools[0] : undefined;
            const expanded = !slim && (on || openCats.includes(g.key));
            const cls = `flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-left text-sm font-semibold transition-colors ${slim ? 'justify-center px-0' : ''} ${on ? 'text-primary' : 'text-foreground/85 hover:bg-foreground/5 hover:text-foreground'} ${on && (slim || single) ? 'bg-primary/15' : ''}`;
            if (single) return <li key={g.key}><ToolLink tool={single} current={on} {...(close ? { onClick: close } : {})} className={cls}><Icon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" /><span className={slim ? 'sr-only' : 'truncate'}>{g.label}</span>{badge([single])}</ToolLink></li>;
            return (
              <li key={g.key}>
                <button type="button" className={cls} aria-expanded={expanded} aria-controls={`mgmt-cat-${g.key}`} title={g.label}
                  onClick={() => { if (slim) { toggle(); if (!openCats.includes(g.key)) toggleCat(g.key); } else if (!on) toggleCat(g.key); }}>
                  <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
                  <span className={slim ? 'sr-only' : 'min-w-0 flex-1 truncate'}>{g.label}</span>
                  {!slim && badge(tools)}
                  {!slim && (expanded ? <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" /> : <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />)}
                </button>
                {expanded && (
                  <div id={`mgmt-cat-${g.key}`} className="mb-1 ml-5 border-l border-border pl-2">
                    {list.map((d) => (
                      <div key={d.key}>
                        {list.length > 1 && <p className="px-2 pb-0.5 pt-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{d.label}</p>}
                        <ul>{d.tools.map((t) => { const cur = t.key === toolKey; return <li key={t.key}><ToolLink tool={t} current={cur} {...(close ? { onClick: close } : {})} className={`flex min-h-10 items-center rounded-lg px-2 text-sm ${cur ? 'bg-primary/15 font-semibold text-primary' : 'text-foreground/80 hover:bg-foreground/5 hover:text-foreground'}`}><span className="truncate">{t.label}</span>{badge([t])}</ToolLink></li>; })}</ul>
                      </div>
                    ))}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </nav>
      <div className="space-y-1 border-t border-border p-2 text-sm">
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
      <aside className={`administration-sidebar fixed inset-y-0 left-0 z-30 hidden border-r border-border bg-background lg:block ${collapsed ? 'w-16' : 'w-72'}`} data-testid="mgmt-sidebar" data-collapsed={collapsed ? 'true' : 'false'}>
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
      <div className={`min-w-0 ${collapsed ? 'lg:pl-16' : 'lg:pl-72'}`}>
        <header className="sticky top-0 z-20 border-b border-border bg-background/95 pt-[env(safe-area-inset-top)] backdrop-blur">
          <div className="flex min-h-14 items-center gap-2 px-3 py-1.5 lg:gap-3 lg:px-8">
            <button type="button" onClick={() => setDrawer(true)} aria-label="Open the management menu" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-border lg:hidden"><Menu className="h-5 w-5" aria-hidden="true" /></button>
            <span className="min-w-0 flex-1 truncate text-sm font-semibold">{tier ? STAFF_PORTAL_TITLE[tier] : "Management"}</span>
            <Link to="/store" data-testid="mgmt-to-seller-hub" className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg border border-border px-3 text-xs font-bold hover:border-primary hover:text-primary" aria-label="Switch to your Seller Hub"><Store className="h-4 w-4" aria-hidden /><span className="hidden sm:inline">Seller Hub</span></Link>
            <span className="hidden shrink-0 text-xs text-muted-foreground xl:block">Authorized personnel only</span>
          </div>
          <nav aria-label="You are here" className="flex min-h-9 flex-wrap items-center gap-x-1.5 gap-y-0.5 border-t border-border px-4 py-1 text-xs text-muted-foreground lg:px-8" data-testid="mgmt-path">
            {tier ? <Link to="/admin" className="hover:text-primary" data-testid="mgmt-portal-name">{STAFF_PORTAL_TITLE[tier]}</Link> : <span className="inline-block h-3 w-24 animate-pulse rounded bg-foreground/10 align-middle" aria-hidden="true" />}
            {active && active.tool.key !== 'dashboard' && <><span aria-hidden="true">/</span><span>{groupLabel(active.department.group)}</span>
              {active.department.label !== groupLabel(active.department.group) && <><span aria-hidden="true">/</span><span>{active.department.label}</span></>}
              {active.tool.label !== active.department.label && <><span aria-hidden="true">/</span><span className="font-semibold text-foreground" aria-current="page">{active.tool.label}</span></>}</>}
          </nav>
        </header>
        <OpenShiftReminder />
        <main id="main-content" className="mx-auto min-w-0 max-w-7xl px-0 pb-10">
          <ManagementAttention />
          {(pins.length > 0 || toolKey === 'dashboard') && (
            <section aria-label="Quick Access" data-testid="mgmt-quick-strip" className="mb-2 grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 px-4 lg:px-8">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Quick Access</h2>
              {pins.length === 0 ? <p className="truncate text-xs text-muted-foreground">Open any tool and choose “Add to Quick Access” to keep it here.</p>
                : <ul className="flex min-w-0 gap-1.5 overflow-x-auto py-0.5">{pins.map(({ tool }, i) => (
                  <li key={tool.key} className="flex shrink-0 items-center">
                    <ToolLink tool={tool} current={tool.key === toolKey} className={`inline-flex min-h-10 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold ${tool.key === toolKey ? 'border-primary/60 text-primary' : 'border-border bg-card hover:border-primary/60'}`}><Star className="h-3 w-3 shrink-0 fill-current text-primary" aria-hidden="true" /><span className="whitespace-nowrap">{tool.label}</span></ToolLink>
                    {editPins && <>
                      {pins.length > 1 && <button type="button" disabled={i === 0} aria-label={`Move ${tool.label} earlier`} onClick={() => updateShortcuts((s) => movePin(s, tool.key, -1))} className="flex h-10 w-7 items-center justify-center text-muted-foreground hover:text-foreground disabled:opacity-30"><ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /></button>}
                      <button type="button" aria-label={`Remove ${tool.label} from Quick Access`} onClick={() => updateShortcuts((s) => togglePin(s, tool.key))} className="flex h-10 w-7 items-center justify-center text-muted-foreground hover:text-destructive"><X className="h-3.5 w-3.5" aria-hidden="true" /></button>
                    </>}
                  </li>))}</ul>}
              {pins.length > 0 ? <button type="button" aria-pressed={editPins} aria-label="Edit Quick Access" title="Edit Quick Access" onClick={() => setEditPins((e) => !e)} className={`flex h-10 w-10 items-center justify-center rounded-lg ${editPins ? 'text-primary' : 'text-muted-foreground hover:text-foreground'}`}><Pencil className="h-4 w-4" aria-hidden="true" /></button> : <span />}
            </section>
          )}
          <div className="px-4 lg:px-8"><ManagementSearch departments={departments} canRestrict={tier === 'owner' || tier === 'admin'} /></div>
          {active && (
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 px-4 pt-3 lg:px-8" data-testid="mgmt-page-title">
              <div className="min-w-0">
                <p className="text-lg font-semibold tracking-tight lg:text-xl">{active.tool.label}</p>
                <p className="mt-0.5 text-sm text-muted-foreground">{active.tool.about}</p>
              </div>
              {offeredActive && active.tool.key !== 'dashboard' && (
                <button type="button" aria-pressed={pinned} data-testid="mgmt-pin" onClick={() => updateShortcuts((s) => togglePin(s, active.tool.key))} title={pinned ? 'Remove from Quick Access' : 'Add to Quick Access'}
                  className={`inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-sm font-semibold ${pinned ? 'border-primary/60 text-primary' : 'border-border text-muted-foreground hover:text-foreground'}`}>
                  <Star className={`h-4 w-4 ${pinned ? 'fill-current' : ''}`} aria-hidden="true" /><span className="hidden sm:inline">{pinned ? 'In Quick Access' : 'Add to Quick Access'}</span><span className="sr-only sm:hidden">{pinned ? 'Remove from Quick Access' : 'Add to Quick Access'}</span>
                </button>
              )}
              {siblings.length > 1 && (
                <label className="col-span-2 block max-w-sm" data-testid="mgmt-workspaces">
                  <span className="text-xs text-muted-foreground">More in {activeDept?.label}</span>
                  <select className="mt-1 h-11 w-full rounded-lg border border-border bg-background px-3 text-base sm:text-sm" value={active.tool.key}
                    onChange={(e) => { const t = siblings.find((x) => x.key === e.target.value); if (!t) return; const search = t.tab ? { ...t.search, tab: t.tab } : t.search; void navigate({ to: (t.tab ? '/admin' : t.to ?? '/admin') as never, ...(search ? { search: search as never } : {}) }); }}>
                    {siblings.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
                  </select>
                </label>
              )}
            </div>
          )}
          <PageBack />
          <div className="min-w-0 overflow-x-auto">{children}</div>
        </main>
      </div>
    </div>
  );
}
