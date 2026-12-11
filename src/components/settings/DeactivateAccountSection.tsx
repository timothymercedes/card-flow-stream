import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { PauseCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DEACTIVATION_BLOCKERS, DEACTIVATION_TEXT, type DeactivationBlocker, type IdentityCheck } from "@/lib/accountDeactivation";
import { deactivateAccountFn, getDeactivationStatusFn, reactivateAccountFn } from "@/lib/accountDeactivation.functions";
import { tx, useTxLanguage } from "@/lib/phase2Text";

export const deactivationKey = (userId: string) => ["account-deactivation", userId] as const;
/** The browser's own yes/no read used by the site-wide notice; refreshed together with the status. */
export const deactivatedKey = (userId: string) => ["account-deactivated", userId] as const;

function useRefresh(userId: string) {
  const queryClient = useQueryClient();
  return () => Promise.all([queryClient.invalidateQueries({ queryKey: deactivationKey(userId) }), queryClient.invalidateQueries({ queryKey: deactivatedKey(userId) })]);
}

function Blockers({ list }: { list: DeactivationBlocker[] }) {
  if (!list.length) return null;
  return <div role="alert" className="rounded-lg border border-border bg-muted/40 p-3 text-sm"><p className="font-semibold">{tx("Before you can deactivate:")}</p><ul className="mt-1 list-disc space-y-1 pl-5 text-muted-foreground">{list.map((b) => <li key={b}>{tx(DEACTIVATION_BLOCKERS[b])}</li>)}</ul></div>;
}

function Confirm({ kind, value, onChange, disabled }: { kind: IdentityCheck; value: string; onChange: (v: string) => void; disabled: boolean }) {
  if (kind === "recent_sign_in") return <p className="text-sm text-muted-foreground">{tx(DEACTIVATION_TEXT.signInAgain)}</p>;
  return <label className="block space-y-1 text-sm"><span className="font-semibold">{tx("Enter your password to confirm")}</span><Input type="password" autoComplete="current-password" value={value} disabled={disabled} maxLength={200} onChange={(e) => onChange(e.target.value)} /></label>;
}

/** Shown in Settings and on the site-wide notice: confirm identity, then come back. */
export function ReactivateForm({ userId, confirm }: { userId: string; confirm: IdentityCheck }) {
  const reactivate = useServerFn(reactivateAccountFn);
  const refresh = useRefresh(userId);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit() {
    if (busy) return;
    setBusy(true); setError(null);
    try {
      const result = await reactivate({ data: confirm === "password" ? { password } : {} });
      if (!result.ok) { setError(result.error); return; }
      setPassword("");
      toast.success(tx("Welcome back. Your account is active again."));
      if (result.listingsKeptHidden) toast.message(tx("Some items stay hidden because an account limit applies."));
      await refresh();
    } catch { setError(DEACTIVATION_TEXT.failed); }
    finally { setBusy(false); }
  }
  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <Confirm kind={confirm} value={password} onChange={setPassword} disabled={busy} />
      {error && <p role="alert" className="text-sm text-destructive">{tx(error)}</p>}
      <Button type="submit" disabled={busy || (confirm === "password" && !password)}>{busy ? tx("Working…") : tx("Reactivate my account")}</Button>
    </form>
  );
}

export function DeactivateAccountSection({ userId }: { userId: string }) {
  useTxLanguage();
  const read = useServerFn(getDeactivationStatusFn);
  const deactivate = useServerFn(deactivateAccountFn);
  const refresh = useRefresh(userId);
  const status = useQuery({ queryKey: deactivationKey(userId), queryFn: () => read(), staleTime: 0, retry: false });
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [blocked, setBlocked] = useState<DeactivationBlocker[] | null>(null);

  async function submit() {
    if (busy) return;
    setBusy(true); setError(null); setBlocked(null);
    try {
      const s = status.data;
      const result = await deactivate({ data: s?.installed && s.confirm === "password" ? { password } : {} });
      if (!result.ok) { setError(result.error); setBlocked(result.blockers ?? null); return; }
      setPassword("");
      toast.success(tx("Your account is deactivated. You can come back any time."));
      await refresh();
    } catch { setError(DEACTIVATION_TEXT.failed); }
    finally { setBusy(false); }
  }

  const intro = (
    <div className="pb-panel p-4">
      <div className="flex items-start gap-3"><PauseCircle className="mt-0.5 h-5 w-5 shrink-0 text-gold" aria-hidden="true" /><div><h2 className="text-lg font-bold">{tx("Account deactivation")}</h2><p className="mt-1 text-sm text-muted-foreground">{tx("Take a break without deleting anything. You can come back whenever you like.")}</p></div></div>
      <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
        <li>{tx("Your posts, Stories and items for sale are hidden and people can no longer find you in search while you are away.")}</li>
        <li>{tx("Your orders, refunds, disputes and anything you owe stay exactly as they are.")}</li>
        <li>{tx("Account limits or suspensions stay in place when you come back.")}</li>
      </ul>
    </div>
  );
  if (status.isPending) return <p role="status" className="py-4 text-sm text-muted-foreground">{tx("Loading…")}</p>;
  const s = status.data;
  if (status.isError || !s || !s.installed) return <section aria-label={tx("Account deactivation")} className="space-y-4">{intro}<p role="status" className="pb-panel p-4 text-sm text-muted-foreground">{tx(DEACTIVATION_TEXT.unavailable)}</p></section>;
  if (s.deactivated) return (
    <section aria-label={tx("Account deactivation")} className="space-y-4">
      {intro}
      <div className="pb-panel space-y-3 p-4"><p className="text-sm font-semibold">{tx("Your account is deactivated")}</p><ReactivateForm userId={userId} confirm={s.confirm} /></div>
    </section>
  );
  const blockers = blocked ?? s.blockers;
  return (
    <section aria-label={tx("Account deactivation")} className="space-y-4">
      {intro}
      <form className="pb-panel space-y-3 p-4" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <Blockers list={blockers} />
        <Confirm kind={s.confirm} value={password} onChange={setPassword} disabled={busy} />
        {error && <p role="alert" className="text-sm text-destructive">{tx(error)}</p>}
        <Button type="submit" variant="destructive" disabled={busy || blockers.length > 0 || (s.confirm === "password" && !password)}>{busy ? tx("Working…") : tx("Deactivate my account")}</Button>
      </form>
    </section>
  );
}
