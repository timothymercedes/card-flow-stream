import { StorageImage } from '@/components/StorageMedia';
import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { searchUsersFn } from "@/lib/moderation.functions";
import { normalizeUserQuery } from "@/lib/userSearch";

type Row = { id: string; username: string; shop_name?: string | null; full_name?: string | null; avatar_url?: string | null };

/** Username box with live account suggestions (username, store name, name or full user ID). */
export function AdminUserPicker({ value, onChange }: { value: string; onChange: (username: string) => void }) {
  const search = useServerFn(searchUsersFn);
  const [rows, setRows] = useState<Row[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const reqId = useRef(0);

  useEffect(() => {
    const q = normalizeUserQuery(value);
    if (!q || !open) { setRows([]); return; }
    const id = ++reqId.current;
    setLoading(true);
    const t = window.setTimeout(async () => {
      try {
        const r = await search({ data: { q, limit: 8 } });
        if (id === reqId.current) setRows(r.rows as Row[]);
      } catch { if (id === reqId.current) setRows([]); }
      finally { if (id === reqId.current) setLoading(false); }
    }, 200);
    return () => window.clearTimeout(t);
  }, [value, open, search]);

  return (
    <div className="relative">
      <input
        aria-label="Find user"
        placeholder="Search by username, store name or user ID"
        value={value}
        autoComplete="off"
        onFocus={() => setOpen(true)}
        onBlur={() => window.setTimeout(() => setOpen(false), 150)}
        onChange={(e) => { onChange(e.target.value); setOpen(true); }}
        className="w-full rounded-lg bg-input px-3 py-2 text-xs outline-hidden"
      />
      {open && normalizeUserQuery(value) && (
        <ul role="listbox" aria-label="Matching users" className="absolute z-30 mt-1 max-h-72 w-full overflow-y-auto rounded-lg border border-border bg-popover shadow-lg">
          {loading && rows.length === 0 && <li className="px-3 py-2 text-xs text-muted-foreground">Searching…</li>}
          {!loading && rows.length === 0 && <li className="px-3 py-2 text-xs text-muted-foreground">No matching users</li>}
          {rows.map((r) => (
            <li key={r.id}>
              <button type="button" role="option" aria-selected={false}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => { onChange(r.username); setOpen(false); }}
                className="grid w-full grid-cols-[auto_minmax(0,1fr)] items-center gap-2 px-3 py-2 text-left hover:bg-muted">
                <span className="h-7 w-7 shrink-0 overflow-hidden rounded-full bg-muted text-center text-[11px] font-bold leading-7">
                  {r.avatar_url ? <StorageImage src={r.avatar_url} alt="" className="h-full w-full object-cover" /> : (r.username?.[0] ?? "?").toUpperCase()}
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-xs font-bold">@{r.username}{r.full_name ? <span className="font-normal text-muted-foreground"> · {r.full_name}</span> : null}</span>
                  <span className="block truncate text-[10px] text-muted-foreground">{r.shop_name ? `${r.shop_name} · ` : ""}ID {r.id.slice(0, 8)}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
