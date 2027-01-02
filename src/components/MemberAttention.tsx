import { useState } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { useMemberAttention } from "@/hooks/useMemberAttention";
import { memberAttentionItems, memberCaughtUp, type MemberCountKey } from "@/lib/memberAttention";
import { tx, useTxLanguage } from "@/lib/phase2Text";

/**
 * Needs Your Attention for members, at the top of their own sections: one slim row per queue with its real count
 * and a View Now link to the matching records. `only` keeps the panel to the section's own queues. It says so when
 * everything is done and stays out of the way while the counts are still loading.
 */
const FIRST = 4;
export function MemberAttention({ only, className = "mb-4", quietWhenClear = false }: { only?: readonly MemberCountKey[]; className?: string; /** Nothing waiting: show nothing on a phone, where the panel would only push the page's own list down. */ quietWhenClear?: boolean }) {
  useTxLanguage();
  const { counts, signedIn, ready } = useMemberAttention();
  const [all, setAll] = useState(false);
  const pathname = useRouterState({ select: (st) => st.location.pathname });
  if (!signedIn) return null;
  const items = memberAttentionItems(counts, only);
  if (!items.length && !(ready && memberCaughtUp(counts, only))) return null;
  return <section aria-label={tx("Needs Your Attention")} data-testid="member-attention" className={`rounded-xl border border-primary/40 bg-card px-3 py-2 ${!items.length && quietWhenClear ? "hidden sm:block" : ""} ${className}`}>
    <h2 className="text-sm font-semibold text-primary">{tx("Needs Your Attention")}</h2>
    {!items.length ? <p data-testid="member-attention-clear" className="pb-1 text-sm text-muted-foreground">{tx("You’re all caught up")}</p>
      : <ul className="mt-1.5 grid gap-1.5 pb-1 sm:grid-cols-2">{(all ? items : items.slice(0, FIRST)).map((i) => <li key={i.key} data-testid={`member-attention-${i.key}`} className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 rounded-lg border border-border py-1 pl-2 pr-1">
        <span title={i.count === null ? tx("Count unavailable") : undefined} className={`min-w-7 rounded-full px-2 py-0.5 text-center text-xs font-semibold tabular-nums ${i.count === null ? "bg-muted text-muted-foreground" : i.urgent ? "bg-destructive/15 text-destructive" : "bg-primary/15 text-primary"}`}>{i.count ?? "—"}</span>
        <span className="truncate text-sm font-medium">{tx(i.label)}</span>
        {/* A queue that is this very page, with nothing to filter, is already below: no button that leads nowhere. */}
        {i.to === pathname && !i.search && !i.hash ? <span aria-hidden="true" /> : <Link to={i.to as never} {...(i.params ? { params: i.params as never } : {})} {...(i.search ? { search: i.search as never } : {})} {...(i.hash ? { hash: i.hash } : {})} aria-label={`${tx("View Now")}: ${tx(i.label)}`} className="inline-flex min-h-10 items-center rounded-lg bg-primary px-2.5 text-xs font-semibold text-primary-foreground">{tx("View Now")}</Link>}
      </li>)}</ul>}
    {items.length > FIRST && <button type="button" onClick={() => setAll((v) => !v)} aria-expanded={all} className="min-h-9 text-xs font-semibold text-primary">{all ? tx("Show fewer") : `${tx("Show all")} (${items.length})`}</button>}
  </section>;
}
