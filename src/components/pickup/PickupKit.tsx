import { PagedRecords } from '@/components/admin/ManagementKit';
import { useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { ShieldAlert } from "lucide-react";
import { EmptyPanel } from "@/components/PageKit";
import type { ProgrammeState } from "@/lib/pickupCenter";
import { tx } from "@/lib/phase2Text";

export const when = (iso: string | null | undefined) => iso ? new Date(iso).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "—";
export const shortId = (id: string | null | undefined) => id ? id.slice(0, 8) : "—";

/** Loads one server answer for the signed-in member and reloads on request. */
export function useServerLoad<T>(load: () => Promise<T>, enabled: boolean) {
  const fn = useRef(load); fn.current = load;
  const [data, setData] = useState<T | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    fn.current().then((d) => { if (live) { setData(d); setFailed(false); } }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [enabled, tick]);
  return { data, failed, reload: () => setTick((t) => t + 1) };
}

/** Runs one action, shows what the server answered, then refreshes. */
export function useRun(onDone: () => void) {
  const [busy, setBusy] = useState(false);
  const active = useRef(false);
  async function run(work: () => Promise<{ ok: boolean; error?: string }>, done?: string): Promise<boolean> {
    if (active.current) return false;
    active.current = true; setBusy(true);
    try {
      const r = await work();
      if (r.ok) { if (done) toast.success(tx(done)); onDone(); } else toast.error(r.error ? tx(r.error) : tx("That didn't go through. Please try again."), { id: "pickup-action-error" }); // pickup refusals are already member-safe (pickupCenter.server refusal)
      return r.ok;
    } catch { toast.error(tx("That didn't go through. Please try again.")); return false; }
    finally { active.current = false; setBusy(false); }
  }
  return { busy, run };
}

export function ProgrammeNotice({ state }: { state: ProgrammeState }) {
  if (state.installed && state.enabled) return null;
  return (
    <EmptyPanel icon={ShieldAlert} tone="gold" title={tx("Local Pickup isn't open for new orders")} role="status" compact>
      {tx("No new pickups, charges or wallet credits can start while it is off. If you already paid for a pickup, you can still finish it below.")}
    </EmptyPanel>
  );
}

export function SimpleTable<T>({ rows, columns, empty, rowKey }: { rows: T[]; columns: { head: string; cell: (row: T) => ReactNode; right?: boolean }[]; empty: string; rowKey: (row: T) => string | number }) {
  if (!rows.length) return <p className="py-4 text-center text-xs text-muted-foreground">{empty}</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[520px] text-left text-xs">
        <thead><tr className="border-b border-border text-[10px] uppercase tracking-wider text-muted-foreground">
          {columns.map((c) => <th key={c.head} className={`px-2 py-2 font-bold ${c.right ? "text-right" : ""}`}>{c.head}</th>)}
        </tr></thead>
        <tbody><PagedRecords rows={rows} as="tr" label="rows">{(page) => page.map((r) => (
          <tr key={rowKey(r)} className="border-b border-border/50 align-top">
            {columns.map((c) => <td key={c.head} className={`px-2 py-2 ${c.right ? "text-right tabular-nums" : ""}`}>{c.cell(r)}</td>)}
          </tr>
        ))}</PagedRecords></tbody>
      </table>
    </div>
  );
}
