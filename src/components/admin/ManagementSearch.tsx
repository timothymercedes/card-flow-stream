import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Clock, CreditCard, FileText, Flag, Gem, Landmark, LifeBuoy, Radio, Search, ShoppingBag, Tag, User, Wrench, X, type LucideIcon } from "lucide-react";
import { managementSearchFn } from "@/lib/managementSearch.functions";
import { searchTools, type MgmtDepartment } from "@/lib/managementCenter";
import { cleanSearch, rememberSearch, type MgmtHit } from "@/lib/managementShortcuts";
import { ToolLink } from "./ManagementShell";
import { useMgmtShortcuts } from "./useMgmtShortcuts";

const KIND: Record<MgmtHit["kind"], { label: string; icon: LucideIcon }> = {
  member: { label: "Members, sellers and staff", icon: User }, order: { label: "Orders and shipments", icon: ShoppingBag }, transaction: { label: "Payments (Owner only)", icon: CreditCard }, withdrawal: { label: "Seller withdrawals (Owner only)", icon: Landmark }, ticket: { label: "Support tickets", icon: LifeBuoy },
  report: { label: "Reports", icon: Flag }, listing: { label: "Listings and auctions", icon: Tag }, show: { label: "Live shows", icon: Radio }, founder: { label: "Founders", icon: Gem },
};
const ORDER: MgmtHit["kind"][] = ["member", "order", "transaction", "withdrawal", "ticket", "report", "listing", "show", "founder"];

/**
 * One search for the whole Management Center: tools and settings at once, and matching records as you type. Choosing a
 * result only opens it; a restriction or any other action is never carried out by the search itself.
 */
export function ManagementSearch({ departments, canRestrict }: { departments: readonly MgmtDepartment[]; canRestrict: boolean }) {
  const run = useServerFn(managementSearchFn);
  const [shortcuts, update] = useMgmtShortcuts();
  const [text, setText] = useState(""), [open, setOpen] = useState(false);
  const [hits, setHits] = useState<MgmtHit[]>([]), [state, setState] = useState<"idle" | "loading" | "ready" | "error" | "partial">("idle");
  const box = useRef<HTMLDivElement>(null), req = useRef(0);
  const words = cleanSearch(text);
  const tools = useMemo(() => searchTools(departments, words).slice(0, 6), [departments, words]);

  useEffect(() => {
    const id = ++req.current;
    if (words.length < 2) { setHits([]); setState("idle"); return; }
    setState("loading");
    const t = window.setTimeout(async () => {
      try { const r = await run({ data: { q: words } }); if (id === req.current) { setHits(r.hits); setState(r.partial ? "partial" : "ready"); } }
      catch { if (id === req.current) { setHits([]); setState("error"); } }
    }, 280);
    return () => window.clearTimeout(t);
  }, [words, run]);
  useEffect(() => {
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", away); document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", key); };
  }, []);
  const chosen = () => { update((s) => rememberSearch(s, words)); setOpen(false); setText(""); };
  const row = "block min-h-11 rounded-lg px-3 py-2 text-sm hover:bg-primary/10 focus-visible:bg-primary/10";

  return (
    <div ref={box} className="relative min-w-0 flex-1" data-testid="mgmt-search">
      <label className="relative block">
        <span className="sr-only">Search the Management Center</span>
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <input type="search" role="combobox" aria-expanded={open} aria-controls="mgmt-search-results" autoComplete="off" value={text} onFocus={() => setOpen(true)} onChange={(e) => { setText(e.target.value); setOpen(true); }}
          placeholder="Search members, orders, tools…" className="h-11 w-full rounded-lg border border-border bg-background pl-9 pr-10 text-base outline-hidden focus-visible:border-primary sm:text-sm [&::-webkit-search-cancel-button]:hidden" />
        {text && <button type="button" aria-label="Clear the search" onClick={() => { setText(""); setOpen(true); }} className="absolute right-0 top-0 flex h-11 w-11 items-center justify-center text-muted-foreground"><X className="h-4 w-4" aria-hidden="true" /></button>}
      </label>
      {open && (
        <div id="mgmt-search-results" data-testid="mgmt-search-results" className="absolute inset-x-0 top-full z-40 mt-1 max-h-[min(70dvh,32rem)] overflow-y-auto rounded-xl border border-border bg-background p-2 shadow-xl">
          {words.length < 2 ? (
            shortcuts.searches.length === 0
              ? <p className="px-3 py-3 text-sm text-muted-foreground">Type a username, name, sign-in email, member ID, order number, tracking number, case ID or the name of a tool.</p>
              : <><p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Recent searches</p>
                <ul>{shortcuts.searches.map((s) => <li key={s}><button type="button" className={`${row} flex w-full items-center gap-2 text-left`} onClick={() => setText(s)}><Clock className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" /><span className="truncate">{s}</span></button></li>)}</ul></>
          ) : (
            <>
              {tools.length > 0 && <section aria-label="Tools and settings"><p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Tools and settings</p>
                <ul>{tools.map(({ department, tool }) => <li key={tool.key}><ToolLink tool={tool} onClick={chosen} className={`${row} grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3`}><Wrench className="h-4 w-4 text-primary" aria-hidden="true" /><span className="min-w-0"><span className="block truncate font-semibold">{tool.label}</span><span className="block truncate text-xs text-muted-foreground">{department.label}</span></span></ToolLink></li>)}</ul></section>}
              {ORDER.map((kind) => { const list = hits.filter((h) => h.kind === kind); if (!list.length) return null; const K = KIND[kind]; return (
                <section key={kind} aria-label={K.label}><p className="px-3 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{K.label}</p>
                  <ul>{list.map((h) => (
                    <li key={h.kind + h.id} className="rounded-lg hover:bg-primary/5">
                      <Link to={h.to as never} {...(h.search ? { search: h.search as never } : {})} {...(h.params ? { params: h.params as never } : {})} onClick={chosen} className={`${row} grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3`}>
                        <K.icon className="mt-0.5 h-4 w-4 text-primary" aria-hidden="true" />
                        <span className="min-w-0"><span className="block truncate font-semibold">{h.title}{h.restricted && <span className="ml-2 rounded-full bg-destructive/20 px-2 py-0.5 text-[10px] font-bold text-destructive">Restricted</span>}</span><span className="block text-xs text-muted-foreground">{h.detail}</span></span>
                      </Link>
                      {h.kind === "member" && (
                        <div className="flex flex-wrap gap-2 px-3 pb-2 pl-10">
                          <Link to="/admin" search={{ tab: "mod_users", member: h.id } as never} onClick={chosen} className="inline-flex min-h-9 items-center rounded-lg border border-border px-3 text-xs font-semibold hover:border-primary">Management profile</Link>
                          {h.username && <Link to="/admin" search={{ tab: "support", member: h.username } as never} onClick={chosen} className="inline-flex min-h-9 items-center rounded-lg border border-border px-3 text-xs font-semibold hover:border-primary">Support tickets</Link>}
                          {h.username && h.seller && canRestrict && <Link to="/admin" search={{ tab: "seller_badges", member: h.username } as never} onClick={chosen} className="inline-flex min-h-9 items-center rounded-lg border border-border px-3 text-xs font-semibold hover:border-primary">Seller badges</Link>}
                          {h.username && <Link to="/@{$username}" params={{ username: h.username }} onClick={chosen} className="inline-flex min-h-9 items-center rounded-lg border border-border px-3 text-xs font-semibold hover:border-primary">Public profile</Link>}
                          {canRestrict && <Link to="/admin" search={{ tab: "suspensions", member: h.id } as never} onClick={chosen} className="inline-flex min-h-9 items-center rounded-lg border border-destructive/50 px-3 text-xs font-semibold text-destructive hover:bg-destructive/10">Suspend account…</Link>}
                        </div>
                      )}
                    </li>
                  ))}</ul></section>
              ); })}
              {state === "loading" && <p role="status" className="px-3 py-3 text-sm text-muted-foreground">Searching records…</p>}
              {state === "error" && <p role="alert" className="px-3 py-3 text-sm text-destructive">Records could not be searched. Enter your staff code in the Management Center, then try again.</p>}
              {state === "partial" && <p role="status" className="px-3 py-2 text-xs text-warning">Some records could not be searched just now, so this list may be incomplete.</p>}
              {(state === "ready" || state === "partial") && hits.length === 0 && tools.length === 0 && <p className="flex items-center gap-2 px-3 py-3 text-sm text-muted-foreground"><FileText className="h-4 w-4" aria-hidden="true" />Nothing your role can open matches “{words}”.</p>}
            </>
          )}
        </div>
      )}
    </div>
  );
}
