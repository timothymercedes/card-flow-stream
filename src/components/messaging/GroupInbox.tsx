import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { X as XIcon } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { groupDb } from "@/hooks/useGroupChat";
import {
  createGroup, groupNameProblem, loadGroupAddChoice, loadGroupMemberLimit, saveGroupAddChoice, setGroupMemberLimit,
  GROUP_ADD_CHOICES, GROUP_ADD_LABEL, GROUP_DESCRIPTION_MAX, GROUP_NAME_MAX, type GroupAddChoice, type GroupResult,
} from "@/lib/groupChat";
import { tx } from "@/lib/phase2Text";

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

/** Who may invite this member to groups. Lives in Settings › Messaging preferences. */
export function GroupInvitePrivacy({ userId }: { userId: string }) {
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

/** Owner-only group size limit. Lives in the Owner Portal (Live communications). */
export function GroupSizeLimit() {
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
