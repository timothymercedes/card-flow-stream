import { useEffect, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { Archive, BellOff, Check, Plus, Search, Users, X as XIcon } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { groupDb, type GroupInboxState } from "@/hooks/useGroupChat";
import {
  answerGroupInvite, createGroup, groupNameProblem, loadGroupAddChoice, loadGroupPictures, loadGroupMemberLimit, saveGroupAddChoice, setGroupMemberLimit, splitInbox,
  GROUP_ADD_CHOICES, GROUP_ADD_LABEL, GROUP_DESCRIPTION_MAX, GROUP_NAME_MAX, type GroupAddChoice, type GroupResult,
} from "@/lib/groupChat";
import { tx } from "@/lib/phase2Text";
import { GroupAvatar } from "./GroupAvatar";

type Person = { id: string; username: string; avatar_url?: string | null };
export const GROUPS_OFF_TEXT = "Group chats are not switched on yet. They open as soon as the pending update is approved.";

/** Shows what went wrong; returns true when the step worked. */
export function groupOutcome(r: GroupResult<unknown>, done?: string): boolean {
  if (r.status === "ok") { if (done) toast.success(tx(done)); return true; }
  toast.error(r.status === "unavailable" ? tx(GROUPS_OFF_TEXT) : tx(r.message));
  return false;
}

export function PeoplePicker({ userId, chosen, onChange, exclude = [] }: { userId: string; chosen: Person[]; onChange: (next: Person[]) => void; exclude?: string[] }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Person[]>([]);
  useEffect(() => {
    const q = query.trim();
    if (!q) { setResults([]); return; }
    let live = true;
    const t = setTimeout(() => {
      (supabase.rpc as unknown as (fn: string, args: object) => PromiseLike<{ data: Person[] | null }>)("search_public_profiles", { _query: q, _limit: 8 })
        .then(({ data }) => { if (live) setResults((data ?? []).filter((p) => p.id !== userId && !exclude.includes(p.id))); });
    }, 200);
    return () => { live = false; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, userId, exclude.join(",")]);
  return (
    <div className="space-y-2">
      {chosen.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {chosen.map((p) => (
            <li key={p.id} className="inline-flex items-center gap-1 rounded-full bg-gold/15 py-1 pl-2.5 pr-1 text-xs font-semibold text-gold ring-1 ring-gold/30">
              @{p.username}
              <button type="button" onClick={() => onChange(chosen.filter((c) => c.id !== p.id))} aria-label={tx("Remove {{label}}", { label: `@${p.username}` })} className="rounded-full p-0.5 hover:bg-gold/20"><XIcon className="h-3 w-3" /></button>
            </li>
          ))}
        </ul>
      )}
      <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={tx("Search members by username")} aria-label={tx("Search members by username")}
        className="w-full min-w-0 rounded-lg bg-input px-3 py-2 text-sm outline-hidden focus-visible:ring-2 focus-visible:ring-ring" />
      {results.length > 0 && (
        <ul className="max-h-44 divide-y divide-border/60 overflow-y-auto rounded-lg border border-border">
          {results.map((p) => {
            const picked = chosen.some((c) => c.id === p.id);
            return (
              <li key={p.id}>
                <button type="button" disabled={picked} onClick={() => { onChange([...chosen, p]); setQuery(""); }}
                  className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-2 px-3 py-2 text-left text-sm hover:bg-muted disabled:opacity-50">
                  <span className="truncate">@{p.username}</span>
                  <span className="text-xs text-muted-foreground">{picked ? tx("Added") : tx("Add")}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export function CreateGroupDialog({ userId, open, onOpenChange, onCreated }: { userId: string; open: boolean; onOpenChange: (v: boolean) => void; onCreated: () => void }) {
  const nav = useNavigate();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [people, setPeople] = useState<Person[]>([]);
  const [busy, setBusy] = useState(false);
  const problem = groupNameProblem(name, description);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (problem) return toast.error(tx(problem));
    setBusy(true);
    const r = await createGroup(groupDb, name.trim(), description.trim(), people.map((p) => p.id));
    setBusy(false);
    if (!groupOutcome(r)) return;
    if (r.status !== "ok") return;
    const skipped = r.value.skipped.filter((s) => s.reason !== "self").length;
    toast.success(skipped ? tx("Group created. {{label}} could not be invited.", { label: skipped === 1 ? tx("1 member") : tx("{{label}} members", { label: skipped }) }) : tx("Group created"));
    setName(""); setDescription(""); setPeople([]); onOpenChange(false); onCreated();
    void nav({ to: "/messages/group/$groupId", params: { groupId: r.value.group_id } });
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{tx("Create Group Chat")}</DialogTitle>
          <DialogDescription>{tx("A private conversation for the members you invite. Each person chooses whether to join.")}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-3">
          <label className="block text-sm font-semibold">{tx("Group name")}
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={GROUP_NAME_MAX} required autoFocus
              className="mt-1 w-full min-w-0 rounded-lg bg-input px-3 py-2 text-sm font-normal outline-hidden focus-visible:ring-2 focus-visible:ring-ring" />
          </label>
          <label className="block text-sm font-semibold">{tx("Description (optional)")}
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={GROUP_DESCRIPTION_MAX} rows={2}
              className="mt-1 w-full min-w-0 resize-none rounded-lg bg-input px-3 py-2 text-sm font-normal outline-hidden focus-visible:ring-2 focus-visible:ring-ring" />
          </label>
          <div>
            <p className="mb-1 text-sm font-semibold">{tx("Invite members")}</p>
            <PeoplePicker userId={userId} chosen={people} onChange={setPeople} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>{tx("Cancel")}</Button>
            <Button type="submit" disabled={busy || !!problem}>{busy ? tx("Creating…") : tx("Create group")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function AddChoice({ userId }: { userId: string }) {
  const [choice, setChoice] = useState<GroupAddChoice | null>(null);
  useEffect(() => { void loadGroupAddChoice(groupDb, userId).then((r) => { if (r.status === "ok") setChoice(r.value); }); }, [userId]);
  if (!choice) return null;
  return (
    <label className="pb-panel grid gap-1 p-3 text-sm sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
      <span><span className="font-semibold">{tx("Who can invite me to groups")}</span><span className="block text-xs text-muted-foreground">{tx("Members you blocked can never invite you.")}</span></span>
      <select value={choice} aria-label={tx("Who can invite me to groups")}
        onChange={async (e) => { const next = e.target.value as GroupAddChoice; const r = await saveGroupAddChoice(groupDb, userId, next); if (groupOutcome(r, "Saved")) setChoice(next); }}
        className="min-w-0 rounded-lg bg-input px-2 py-2 text-sm">
        {GROUP_ADD_CHOICES.map((c) => <option key={c} value={c}>{tx(GROUP_ADD_LABEL[c])}</option>)}
      </select>
    </label>
  );
}

function OwnerLimit() {
  const [limit, setLimit] = useState<string | null>(null);
  useEffect(() => { void loadGroupMemberLimit(groupDb).then((r) => { if (r.status === "ok") setLimit(String(r.value)); }); }, []);
  if (limit === null) return null;
  return (
    <form className="pb-panel grid gap-2 p-3 text-sm sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-center"
      onSubmit={async (e) => { e.preventDefault(); groupOutcome(await setGroupMemberLimit(groupDb, Number(limit)), "Group size limit saved"); }}>
      <span><span className="font-semibold">{tx("Group size limit (Owner only)")}</span><span className="block text-xs text-muted-foreground">{tx("Between 2 and 500 members. Lowering it never removes anyone.")}</span></span>
      <input type="number" min={2} max={500} value={limit} onChange={(e) => setLimit(e.target.value)} aria-label={tx("Group size limit")} className="w-24 rounded-lg bg-input px-2 py-2 text-sm" />
      <Button type="submit" size="sm" variant="outline">{tx("Save")}</Button>
    </form>
  );
}

export function GroupInbox({ userId, isOwner, inbox, reload, createOpen, onCreateOpen }: {
  userId: string; isOwner: boolean; inbox: GroupInboxState; reload: () => void; createOpen: boolean; onCreateOpen: (v: boolean) => void;
}) {
  const [showArchived, setShowArchived] = useState(false);
  const [query, setQuery] = useState("");
  const [names, setNames] = useState<Record<string, string>>({});
  const [pictures, setPictures] = useState<Record<string, string>>({});
  const joined = inbox.rows.filter((r) => r.status === "active").map((r) => r.group_id).sort().join(",");
  useEffect(() => {
    setPictures({});
    if (!joined) return;
    let live = true;
    void loadGroupPictures(groupDb, joined.split(",")).then((r) => { if (live && r.status === "ok") setPictures(Object.fromEntries((r.value ?? []).flatMap((g) => g.picture_path ? [[g.id, g.picture_path]] : []))); });
    return () => { live = false; };
  }, [joined, userId, inbox.rows]);
  const parts = splitInbox(inbox.rows, showArchived);
  const groups = parts.groups.filter(group => `${group.name} ${group.description} ${group.last_message ?? ""}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  useEffect(() => { setQuery(""); setShowArchived(false); setNames({}); }, [userId]);
  const inviters = parts.invitations.map((i) => i.invited_by).filter((v): v is string => !!v).join(",");
  useEffect(() => {
    if (!inviters) return;
    (supabase.rpc as unknown as (fn: string, args: object) => PromiseLike<{ data: Person[] | null }>)("public_profiles_by_ids", { _ids: inviters.split(",") })
      .then(({ data }) => setNames(Object.fromEntries((data ?? []).map((p) => [p.id, p.username]))));
  }, [inviters]);

  if (inbox.status === "loading") return <div aria-busy="true" className="space-y-2">{[0, 1, 2].map((i) => <div key={i} className="pb-panel h-16 animate-pulse" />)}</div>;
  if (inbox.status === "unavailable") return (
    <div className="pb-panel p-6 text-center" data-testid="groups-off">
      <Users className="mx-auto mb-2 h-6 w-6 text-gold" aria-hidden="true" />
      <p className="text-sm font-semibold">{tx("Group chats")}</p>
      <p className="mt-1 text-sm text-muted-foreground">{tx(GROUPS_OFF_TEXT)}</p>
    </div>
  );

  async function answer(groupId: string, accept: boolean) {
    if (groupOutcome(await answerGroupInvite(groupDb, groupId, accept), accept ? "You joined the group" : "Invitation declined")) reload();
  }
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button size="sm" onClick={() => onCreateOpen(true)}><Plus />{tx("New group")}</Button>
        {(parts.archivedCount > 0 || showArchived) && (
          <button onClick={() => setShowArchived((v) => !v)} className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-card px-3 text-xs font-semibold text-muted-foreground ring-1 ring-border hover:text-foreground">
            <Archive className="h-3.5 w-3.5" aria-hidden="true" />{showArchived ? tx("Back to groups") : tx("Archived ({{label}})", { label: parts.archivedCount })}
          </button>
        )}
      </div>
      {inbox.status === "error" && <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{tx("Groups could not be loaded.")} <button onClick={reload} className="font-bold underline">{tx("Try again")}</button></p>}
      <div className="relative"><Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" aria-hidden="true" /><Input type="search" maxLength={120} value={query} onChange={e => setQuery(e.target.value)} aria-label={tx("Search your groups")} placeholder={tx("Search your groups")} className="pl-9" /></div>
      {!showArchived && parts.invitations.length > 0 && (
        <section aria-label={tx("Group invitations")} className="space-y-2">
          <h2 className="text-xs font-bold uppercase tracking-wide text-gold">{tx("Invitations")}</h2>
          {parts.invitations.map((i) => (
            <div key={i.group_id} className="pb-panel grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 p-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">{i.name}</p>
                <p className="truncate text-xs text-muted-foreground">{i.invited_by && names[i.invited_by] ? tx("Invited by @{{label}}", { label: names[i.invited_by] }) : tx("Group invitation")} · {tx("{{label}} members", { label: i.member_count })}</p>
              </div>
              <button onClick={() => answer(i.group_id, true)} aria-label={tx("Join {{label}}", { label: i.name })} className="rounded-full bg-primary p-2 text-primary-foreground"><Check className="h-4 w-4" /></button>
              <button onClick={() => answer(i.group_id, false)} aria-label={tx("Decline {{label}}", { label: i.name })} className="rounded-full bg-muted p-2"><XIcon className="h-4 w-4" /></button>
            </div>
          ))}
        </section>
      )}
      {groups.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground"><Users className="mx-auto mb-2 h-6 w-6" aria-hidden="true" />{query.trim() ? tx("No matching groups.") : showArchived ? tx("No archived groups") : tx("No group chats yet. Create one and invite members.")}</p>
      ) : (
        <ul className="space-y-2">
          {groups.map((g) => (
            <li key={g.group_id}>
              <Link to="/messages/group/$groupId" params={{ groupId: g.group_id }} className="pb-panel grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 p-3">
                <GroupAvatar groupId={g.group_id} picturePath={pictures[g.group_id]} name={g.name} />
                <span className="min-w-0">
                  <span className={`block truncate text-sm ${g.unread ? "font-bold" : "font-semibold"}`}>{g.name}{g.muted && <BellOff className="ml-1 inline h-3 w-3 text-muted-foreground" aria-label={tx("Muted")} />}</span>
                  <span className={`block truncate text-xs ${g.unread ? "text-foreground" : "text-muted-foreground"}`}>
                    {g.last_message === "" ? tx("This message was unsent") : g.last_message ? `${g.last_sender ? `@${g.last_sender}: ` : ""}${g.last_message}` : tx("{{label}} members", { label: g.member_count })}
                  </span>
                </span>
                {g.unread > 0 && <span className="shrink-0 rounded-full bg-primary px-2 py-0.5 text-[10px] font-bold text-primary-foreground" aria-label={tx("{{label}} unread", { label: g.unread })}>{g.unread > 99 ? "99+" : g.unread}</span>}
              </Link>
            </li>
          ))}
        </ul>
      )}
      {!showArchived && <AddChoice userId={userId} />}
      {!showArchived && isOwner && <OwnerLimit />}
      <CreateGroupDialog userId={userId} open={createOpen} onOpenChange={onCreateOpen} onCreated={reload} />
    </div>
  );
}
