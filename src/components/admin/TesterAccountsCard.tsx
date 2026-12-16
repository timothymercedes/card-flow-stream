import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { listTesters, setTester } from "@/lib/testers.functions";

/** Owner and Admins: who is in the private testing program. Testers' activity is hidden from regular members. */
export function TesterAccountsCard() {
  const qc = useQueryClient();
  const load = useServerFn(listTesters), change = useServerFn(setTester);
  const q = useQuery({ queryKey: ["tester-accounts"], retry: false, queryFn: () => load() });
  const [name, setName] = useState("");
  const m = useMutation({
    mutationFn: (v: { account: string; on: boolean }) => change({ data: v }),
    onSuccess: (r, v) => {
      if (!r.ok) return void toast.error(r.reason === "not_found" ? "No account has that username." : "That change was refused.");
      toast.success(!r.changed ? "Nothing to change." : v.on ? "Account added to the testing program." : "Account removed from the testing program.");
      if (v.on) setName("");
      void qc.invalidateQueries({ queryKey: ["tester-accounts"] });
    },
    onError: () => toast.error("That change could not be saved. Please try again."),
  });
  const d = q.data;
  return (
    <Card className="p-4" data-testid="tester-accounts">
      <h2 className="font-semibold">Private testers{d?.ok ? ` (${d.testers.length})` : ""}</h2>
      <p className="mt-1 text-sm text-muted-foreground">Listings, posts, profiles, shows and orders of these accounts are visible only to other testers and staff. Regular members cannot find, follow, message or buy from them.</p>
      {d && !d.ok && <p role="alert" className="mt-2 text-sm text-destructive">This list is for the Owner and Admins, or it could not be read.</p>}
      {d?.ok && <>
        <form className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] gap-2" onSubmit={(e) => { e.preventDefault(); if (name.trim()) m.mutate({ account: name.trim(), on: true }); }}>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="@username" aria-label="Username to add as tester" maxLength={80} />
          <Button type="submit" disabled={m.isPending || !name.trim()}>Add tester</Button>
        </form>
        {d.testers.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">No testers are listed.</p> : (
          <ul className="mt-3 divide-y divide-border">
            {d.testers.map((a) => (
              <li key={a.user_id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-2 text-sm">
                <div className="min-w-0"><p className="truncate font-bold">@{a.username ?? "unknown"}</p>
                  <p className="truncate text-xs text-muted-foreground">Added {new Date(a.added_at).toLocaleString()}{a.added_by ? ` by @${a.added_by}` : ""}{a.note ? ` — ${a.note}` : ""}</p></div>
                <Button variant="outline" size="sm" disabled={m.isPending} aria-label={`Remove tester @${a.username ?? a.user_id}`} onClick={() => { if (confirm(`Remove @${a.username ?? "this account"} from the testing program? Its listings and posts become visible to regular members.`)) m.mutate({ account: a.user_id, on: false }); }}><Trash2 className="h-4 w-4" /> Remove</Button>
              </li>
            ))}
          </ul>
        )}
      </>}
    </Card>
  );
}
