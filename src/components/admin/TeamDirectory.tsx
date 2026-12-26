import { PagedRecords } from '@/components/admin/ManagementKit';
import { StorageImage } from '@/components/StorageMedia';
import { STAFF_PORTAL_HEADER, STAFF_PORTAL_MARK } from "@/lib/staffPortalRequest";
import { useMemo, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { toast } from 'sonner';
import { Clock, Search, UserPlus } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AdminUserPicker } from './AdminUserPicker';
import { recordStaffRoleChangeFn } from '@/lib/trustSafety.functions';
import { ASSIGNABLE_ROLES, ROLE_NAME, filterStaff, roleChangeProblem, rolePermissions, staffDirectory, type RoleRow, type StaffMember } from '@/lib/teamDirectory';
import type { StaffRole } from '@/lib/staffPortal';
import { getStaffCaseLoadFn } from '@/lib/ticketCases.functions';

type Assignable = 'admin' | 'moderator' | 'support';
const field = 'h-11 rounded-lg border border-border bg-card px-3 text-sm outline-hidden focus-visible:border-primary';
const since = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '—');

/**
 * Team department: the staff directory with search and filters, Add Staff in guided steps, and each person's
 * role, status and tools. Role changes go through the protected database step (the Owner's role can never be changed),
 * are recorded in the administration history and are announced to the member.
 */
export function TeamDirectory({ rows, state, viewer, suspendedIds, onChanged, onActivity, onTimesheet, onRetry }: {
  rows: RoleRow[]; state: 'loading' | 'ready' | 'error'; viewer: { id: string; roles: readonly string[] }; suspendedIds: ReadonlySet<string>;
  onChanged: () => void; onActivity: (row: RoleRow) => void; onTimesheet: (userId: string) => void; onRetry: () => void;
}) {
  const isOwner = viewer.roles.includes('owner');
  const staff = useMemo(() => staffDirectory(rows, suspendedIds), [rows, suspendedIds]);
  const [words, setWords] = useState(''); const [role, setRole] = useState('all'); const [status, setStatus] = useState('all');
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const ids = staff.map((m) => m.userId).join(',');
  const pictures = useQuery({
    queryKey: ['team-pictures', ids], enabled: !!ids, staleTime: 300_000,
    queryFn: async () => { const { data } = await supabase.from('profiles').select('id, avatar_url').setHeader(STAFF_PORTAL_HEADER, STAFF_PORTAL_MARK).in('id', ids.split(',')); return new Map((data ?? []).map((p) => [p.id, p.avatar_url])); },
  });
  const record = useServerFn(recordStaffRoleChangeFn);
  const [busy, setBusy] = useState(false);
  const shown = filterStaff(staff, { words, role, status });

  async function change(target: StaffMember, next: Assignable | null) {
    // next = the role to hold afterwards; null removes every staff role the Owner may remove.
    const problem = roleChangeProblem(viewer, { id: target.userId, roles: target.roles }, next ?? 'support');
    if (problem) return toast.error(problem);
    setBusy(true);
    try {
      if (next && !target.roles.includes(next)) {
        const { error } = await (supabase.rpc as any)('admin_assign_role', { _target_user: target.userId, _role: next });
        if (error) throw new Error(error.message);
        await record({ data: { userId: target.userId, role: next, change: 'assigned' } }).catch(() => undefined);
      }
      for (const old of target.roles.filter((r): r is Assignable => r !== 'owner' && r !== next)) {
        const { error } = await (supabase.rpc as any)('admin_remove_role', { _target_user: target.userId, _role: old });
        if (error) throw new Error(error.message);
        await record({ data: { userId: target.userId, role: old, change: 'removed' } }).catch(() => undefined);
      }
      toast.success(next ? `${target.username ? `@${target.username}` : 'Member'} is now ${ROLE_NAME[next]}` : 'Staff role removed. The member account is unchanged.');
      setOpen(null); onChanged();
    } catch (e) { toast.error(e instanceof Error ? e.message : 'The role could not be changed.'); onChanged(); }
    finally { setBusy(false); }
  }

  // Reports and support tickets each staff member holds or has finished, from the case records themselves.
  const loadCaseLoad = useServerFn(getStaffCaseLoadFn);
  const caseLoad = useQuery({ queryKey: ['staff-case-load'], queryFn: () => loadCaseLoad(), enabled: isOwner, staleTime: 60_000, retry: false });

  return (
    <div className="space-y-4" data-testid="team-directory">
      <div className="flex flex-wrap items-center gap-2">
        <label className="relative min-w-0 flex-1 basis-48"><span className="sr-only">Search staff</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <input value={words} onChange={(e) => setWords(e.target.value)} placeholder="Search staff by username" className={`${field} w-full pl-9`} /></label>
        <label><span className="sr-only">Role</span><select value={role} onChange={(e) => setRole(e.target.value)} className={field}><option value="all">All roles</option>{(['owner', 'admin', 'moderator', 'support'] as StaffRole[]).map((r) => <option key={r} value={r}>{ROLE_NAME[r]}</option>)}</select></label>
        <label><span className="sr-only">Status</span><select value={status} onChange={(e) => setStatus(e.target.value)} className={field}><option value="all">Active and suspended</option><option value="active">Active</option><option value="suspended">Suspended</option></select></label>
        {isOwner && <Button onClick={() => setAdding(true)} className="min-h-11"><UserPlus className="h-4 w-4" />Add Staff</Button>}
      </div>
      {!isOwner && <p className="text-sm text-muted-foreground">Only the Owner can add, change or remove staff roles.</p>}
      {state === 'loading' && staff.length === 0 ? <p role="status" className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">Loading the team…</p>
        : state === 'error' ? <div role="alert" className="rounded-lg border border-destructive/40 p-4 text-sm">The team couldn’t load. <Button variant="outline" size="sm" className="ml-2" onClick={onRetry}>Try again</Button></div>
        : shown.length === 0 ? <p className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">{staff.length ? 'No staff member matches these filters.' : 'No staff yet.'}</p>
        : (
          <ul className="divide-y divide-border rounded-lg border border-border bg-card">
            <PagedRecords rows={shown} as="li" label="staff members">{(page) => page.map((m) => {
              const picture = pictures.data?.get(m.userId), expanded = open === m.userId;
              const row: RoleRow = { user_id: m.userId, role: m.top, username: m.username, created_at: m.since };
              const editable = isOwner && m.top !== 'owner' && m.userId !== viewer.id;
              return (
                <li key={m.userId}>
                  <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-4 py-3">
                    <span className="h-10 w-10 overflow-hidden rounded-full bg-muted">{picture ? <StorageImage src={picture} alt="" loading="lazy" className="h-full w-full object-cover" /> : <span className="flex h-full items-center justify-center text-sm font-semibold">{(m.username ?? '?')[0]?.toUpperCase()}</span>}</span>
                    <span className="min-w-0">
                      {m.username ? <Link to="/@{$username}" params={{ username: m.username }} className="block truncate font-semibold hover:text-primary">@{m.username}</Link> : <span className="block truncate font-semibold text-muted-foreground">Member {m.userId.slice(0, 8)}</span>}
                      <span className="block truncate text-xs text-muted-foreground">{m.roles.map((r) => ROLE_NAME[r]).join(', ')} · since {since(m.since)} · <span className={m.suspended ? 'text-destructive' : ''}>{m.suspended ? 'Suspended' : 'Active'}</span></span>
                    </span>
                    <Button variant="outline" size="sm" onClick={() => setOpen(expanded ? null : m.userId)} aria-expanded={expanded}>{expanded ? 'Close' : 'Manage'}</Button>
                  </div>
                  {expanded && (
                    <div className="space-y-3 border-t border-border px-4 py-4 text-sm">
                      <div className="flex flex-wrap gap-2">
                        <Button variant="outline" size="sm" onClick={() => onActivity(row)}>Activity and assigned work</Button>
                        {isOwner && <Button variant="outline" size="sm" onClick={() => onTimesheet(m.userId)}><Clock className="h-4 w-4" />Attendance and timesheet</Button>}
                        {isOwner && <Button asChild variant="outline" size="sm"><Link to="/admin/owner/staff-activity">Access codes and sessions</Link></Button>}
                        <Button asChild variant="outline" size="sm"><Link to="/admin" search={{ tab: 'suspensions' }}>{m.suspended ? 'Restore access (Restrictions)' : 'Suspend access (Restrictions)'}</Link></Button>
                      </div>
                      {isOwner && (
                        <dl className="grid grid-cols-3 gap-2" data-testid="staff-case-load">
                          {([['Open cases held', caseLoad.data?.load[m.userId]?.assignedOpen], ['Completed (30 days)', caseLoad.data?.load[m.userId]?.completed30], ['Escalated (30 days)', caseLoad.data?.load[m.userId]?.escalated30]] as const).map(([label, n]) => (
                            <div key={label} className="rounded-lg bg-muted p-2"><dt className="text-xs text-muted-foreground">{label}</dt><dd className="text-base font-bold">{caseLoad.data ? (n ?? 0) : '—'}</dd></div>
                          ))}
                        </dl>
                      )}
                      <details><summary className="cursor-pointer font-medium">What {ROLE_NAME[m.top]} can open</summary>
                        <ul className="mt-2 space-y-1 text-muted-foreground">{rolePermissions(m.top).map((p) => <li key={p.department}><span className="font-medium text-foreground">{p.department}:</span> {p.tools.join(', ')}</li>)}</ul></details>
                      {editable && (
                        <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
                          <span className="font-medium">Change role:</span>
                          {ASSIGNABLE_ROLES.filter((r) => r !== m.top).map((r) => <Button key={r} variant="outline" size="sm" disabled={busy} onClick={() => { if (window.confirm(`Change @${m.username ?? 'this member'} to ${ROLE_NAME[r]}? Their other staff roles are removed.`)) void change(m, r as Assignable); }}>{ROLE_NAME[r]}</Button>)}
                          <Button variant="destructive" size="sm" disabled={busy} onClick={() => { if (window.confirm(`Remove @${m.username ?? 'this member'} from the team? Staff access ends at once. Their member account and past staff records are kept.`)) void change(m, null); }}>Remove from team</Button>
                        </div>
                      )}
                      {m.top === 'owner' && <p className="text-xs text-muted-foreground">The Owner’s role can’t be changed or removed.</p>}
                    </div>
                  )}
                </li>
              );
            })}</PagedRecords>
          </ul>
        )}
      {adding && <AddStaffDialog viewer={viewer} staff={staff} onClose={() => setAdding(false)} onAdd={async (target, r) => { await change(target, r); setAdding(false); }} busy={busy} />}
    </div>
  );
}

/** Add Staff in four steps: find the member, confirm who it is, choose the role and read what it can do, confirm. */
function AddStaffDialog({ viewer, staff, onClose, onAdd, busy }: { viewer: { id: string; roles: readonly string[] }; staff: StaffMember[]; onClose: () => void; onAdd: (target: StaffMember, role: Assignable) => Promise<void>; busy: boolean }) {
  const [step, setStep] = useState(1);
  const [name, setName] = useState('');
  const [found, setFound] = useState<{ id: string; username: string; avatar_url: string | null } | null>(null);
  const [role, setRole] = useState<Assignable>('support');
  const [typed, setTyped] = useState('');
  const [looking, setLooking] = useState(false);
  async function find() {
    const uname = name.trim().replace(/^@+/, '');
    if (!uname) return toast.error('Enter a username, store name or member ID');
    setLooking(true);
    const { data } = await supabase.from('profiles').select('id, username, avatar_url').setHeader(STAFF_PORTAL_HEADER, STAFF_PORTAL_MARK).ilike('username', uname).maybeSingle();
    setLooking(false);
    if (!data?.username) return toast.error('No member has that username. Pick one from the suggestions.');
    setFound({ id: data.id, username: data.username, avatar_url: data.avatar_url }); setStep(2);
  }
  const existing = found ? staff.find((m) => m.userId === found.id) : undefined;
  const target: StaffMember | null = found ? existing ?? { userId: found.id, username: found.username, roles: [], top: 'support', since: null, suspended: false } : null;
  const problem = target ? roleChangeProblem(viewer, { id: target.userId, roles: target.roles }, role) : null;
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="administration-theme max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader><DialogTitle>Add Staff · step {step} of 4</DialogTitle><DialogDescription>{['Find the member', 'Confirm the member', 'Choose the role', 'Confirm'][step - 1]}</DialogDescription></DialogHeader>
        {step === 1 && <div className="space-y-3">
          <p className="text-sm text-muted-foreground">Search by username, store name or member ID, then choose the member from the list.</p>
          <AdminUserPicker value={name} onChange={setName} />
          <div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={() => void find()} disabled={looking}>{looking ? 'Looking…' : 'Next'}</Button></div>
        </div>}
        {step === 2 && found && <div className="space-y-3">
          <div className="flex items-center gap-3 rounded-lg border border-border p-3">
            <span className="h-12 w-12 overflow-hidden rounded-full bg-muted">{found.avatar_url ? <StorageImage src={found.avatar_url} alt="" className="h-full w-full object-cover" /> : null}</span>
            <span className="min-w-0"><span className="block truncate font-semibold">@{found.username}</span><span className="block text-xs text-muted-foreground">Member ID {found.id.slice(0, 8)}</span>
              {existing && <span className="block text-xs text-primary">Already on the team as {existing.roles.map((r) => ROLE_NAME[r]).join(', ')}</span>}</span>
          </div>
          <p className="text-sm">Is this the right member?</p>
          <div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setStep(1)}>Back</Button><Button onClick={() => setStep(3)}>Yes, continue</Button></div>
        </div>}
        {step === 3 && <div className="space-y-3">
          <div role="radiogroup" aria-label="Role" className="grid gap-2 sm:grid-cols-3">{ASSIGNABLE_ROLES.map((r) => <button key={r} type="button" role="radio" aria-checked={role === r} onClick={() => setRole(r as Assignable)} className={`min-h-11 rounded-lg border px-3 text-sm font-semibold ${role === r ? 'border-primary bg-primary/15 text-primary' : 'border-border'}`}>{ROLE_NAME[r]}</button>)}</div>
          <div className="rounded-lg border border-border p-3 text-sm"><p className="font-medium">What {ROLE_NAME[role]} can open</p>
            <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto text-muted-foreground">{rolePermissions(role).map((p) => <li key={p.department}><span className="font-medium text-foreground">{p.department}:</span> {p.tools.join(', ')}</li>)}</ul></div>
          {problem && <p role="alert" className="text-sm text-destructive">{problem}</p>}
          <div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setStep(2)}>Back</Button><Button disabled={!!problem} onClick={() => setStep(4)}>Next</Button></div>
        </div>}
        {step === 4 && found && target && <div className="space-y-3">
          <p className="text-sm">You are adding <span className="font-semibold">@{found.username}</span> as <span className="font-semibold">{ROLE_NAME[role]}</span>. They will be notified, and the assignment is recorded in the administration history.{existing ? ' Their current staff roles are replaced.' : ''}</p>
          <label className="block text-sm"><span className="mb-1 block font-medium">To confirm, type the member’s username</span>
            <input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" className={`${field} w-full`} placeholder={found.username} /></label>
          <div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setStep(3)}>Back</Button>
            <Button disabled={busy || typed.trim().replace(/^@/, '').toLowerCase() !== found.username.toLowerCase()} onClick={() => void onAdd(target, role)}>{busy ? 'Adding…' : `Add as ${ROLE_NAME[role]}`}</Button></div>
        </div>}
      </DialogContent>
    </Dialog>
  );
}
