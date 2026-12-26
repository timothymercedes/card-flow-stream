import { PagedRecords } from '@/components/admin/ManagementKit';
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useAuth } from "@/hooks/useAuth";
import { AppShell } from "@/components/AppShell";
import { supabase } from "@/integrations/supabase/client";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { readIdentityLogFilters, identityLogShortcut, type IdentityLogFilters } from "@/lib/identityAuditFilters";
import {
  getIdentityAuditFn,
  getIdentityActionLogFn,
  mergeIdentitiesFn,
  recanonicalizeIdentityFn,
  type IdentityAudit,
  type IdentityActionLog,
  type DuplicateFingerprintGroup,
} from "@/lib/identityHealth.functions";
import { Fingerprint, RefreshCw, AlertTriangle, CheckCircle2, Languages, Search, Wand2, GitMerge, Loader2, ScrollText, FilterX, Filter } from "lucide-react";

export const Route = createFileRoute("/admin/identity-audit")({
  validateSearch: readIdentityLogFilters,
  head: () => ({ meta: [
    { title: "Identity Audit — PullBid Live Admin" },
    { name: "description", content: "Review identity health and filter the PullBid Live identity remediation action log." },
    { property: "og:title", content: "Identity Audit — PullBid Live Admin" },
    { property: "og:description", content: "Review duplicate fingerprints, invalid languages, and identity audit actions." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: IdentityAuditPage,
});

type FilterTab = "all" | "duplicates" | "languages";

function IdentityAuditPage() {
  const { user } = useAuth();
  const search = Route.useSearch();
  const navigate = useNavigate();
  const [isAdmin, setIsAdmin] = useState(false);
  const [checkingRole, setCheckingRole] = useState(true);
  const [audit, setAudit] = useState<IdentityAudit | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<FilterTab>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [log, setLog] = useState<IdentityActionLog | null>(null);
  const [logLoading, setLogLoading] = useState(false);
  const [logError, setLogError] = useState<string | null>(null);
  const [logFp, setLogFp] = useState(search.logFp ?? "");
  const [logUser, setLogUser] = useState(search.logUser ?? "");
  const [logFrom, setLogFrom] = useState(search.logFrom ?? "");
  const [logTo, setLogTo] = useState(search.logTo ?? "");
  const runAudit = useServerFn(getIdentityAuditFn);
  const runMerge = useServerFn(mergeIdentitiesFn);
  const runRecanon = useServerFn(recanonicalizeIdentityFn);
  const runLog = useServerFn(getIdentityActionLogFn);

  useEffect(() => {
    if (!user) { setCheckingRole(false); return; }
    (async () => {
      const { data } = await supabase.from("user_roles").select("role").eq("user_id", user.id);
      const admin = (data || []).some((r: any) => r.role === "admin" || r.role === "owner");
      setIsAdmin(admin);
      setCheckingRole(false);
      if (admin) { refresh(); }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  async function refresh() {
    setLoading(true);
    setError(null);
    try {
      const res = await runAudit({ data: {} as never });
      setAudit(res);
    } catch (e: any) {
      setError(e?.message ?? "Failed to run audit");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    setLogFp(search.logFp ?? "");
    setLogUser(search.logUser ?? "");
    setLogFrom(search.logFrom ?? "");
    setLogTo(search.logTo ?? "");
    if (isAdmin) void loadLog(search);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin, search.logFp, search.logUser, search.logFrom, search.logTo]);

  async function loadLog(filters: IdentityLogFilters = search) {
    setLogLoading(true);
    setLogError(null);
    try {
      const res = await runLog({
        data: {
          fingerprint: filters.logFp?.trim() ?? "",
          user: filters.logUser?.trim() ?? "",
          from: filters.logFrom ? new Date(filters.logFrom).toISOString() : undefined,
          to: filters.logTo ? new Date(filters.logTo).toISOString() : undefined,
        },
      });
      setLog(res);
    } catch (e: any) {
      setLogError(e?.message ?? "Failed to load action log");
    } finally {
      setLogLoading(false);
    }
  }

  function clearLogFilters() {
    setLogFp("");
    setLogUser("");
    setLogFrom("");
    setLogTo("");
    if (!search.logFp && !search.logUser && !search.logFrom && !search.logTo) void loadLog({});
    void navigate({ to: "/admin/identity-audit", search: {}, resetScroll: false });
  }

  function applyLogFilters() {
    const next = { logFp: logFp.trim() || undefined, logUser: logUser.trim() || undefined, logFrom: logFrom || undefined, logTo: logTo || undefined };
    if (Object.keys(next).every((key) => next[key as keyof IdentityLogFilters] === search[key as keyof IdentityLogFilters])) void loadLog(next);
    void navigate({ to: "/admin/identity-audit", search: next, resetScroll: false });
  }

  function flash(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(null), 4000);
  }

  async function handleMerge(group: DuplicateFingerprintGroup, survivorId: string) {
    if (busyId) return;
    const victims = group.rows.map((r) => r.id).filter((id) => id !== survivorId);
    if (victims.length === 0) return;
    if (!confirm(`Merge ${victims.length} duplicate(s) into ${survivorId.slice(0, 8)}? References will be repointed and the duplicates deleted. This cannot be undone.`)) return;
    setBusyId(group.fingerprint);
    setError(null);
    try {
      const res = await runMerge({ data: { survivor: survivorId, victims } });
      flash(`Merged ${res.merged} duplicate(s) into ${res.survivor.slice(0, 8)}.`);
      await refresh();
      await loadLog();
    } catch (e: any) {
      setError(e?.message ?? "Merge failed");
    } finally {
      setBusyId(null);
    }
  }

  async function handleRecanon(id: string) {
    if (busyId) return;
    if (!confirm(`Recompute the canonical fingerprint for ${id.slice(0, 8)}? If another identity already matches, this one will be merged into it.`)) return;
    setBusyId(id);
    setError(null);
    try {
      const res = await runRecanon({ data: { id } });
      flash(res.result === "merged"
        ? `Merged into existing identity ${res.survivor?.slice(0, 8)}.`
        : `Re-canonicalized ${id.slice(0, 8)}.`);
      await refresh();
      await loadLog();
    } catch (e: any) {
      setError(e?.message ?? "Re-canonicalize failed");
    } finally {
      setBusyId(null);
    }
  }

  const q = searchQuery.trim().toLowerCase();

  const filteredDupGroups = useMemo(() => {
    const groups = audit?.duplicate_fingerprint_groups ?? [];
    if (!q) return groups;
    return groups.filter((g) => g.fingerprint.toLowerCase().includes(q));
  }, [audit, q]);

  const filteredBadLang = useMemo(() => {
    const rows = audit?.invalid_language_rows ?? [];
    if (!q) return rows;
    return rows.filter((r) => r.fingerprint.toLowerCase().includes(q));
  }, [audit, q]);

  const showDups = filter === "all" || filter === "duplicates";
  const showLang = filter === "all" || filter === "languages";

  const visibleDupGroups = showDups ? filteredDupGroups : [];
  const visibleBadLang = showLang ? filteredBadLang : [];

  if (!user) return <AppShell><div className="p-8 text-center text-sm">Sign in.</div></AppShell>;
  if (checkingRole) return <AppShell><div className="p-8 text-center text-sm text-muted-foreground">Loading…</div></AppShell>;
  if (!isAdmin) return (
    <AppShell><div className="p-8 text-center">
      <p className="text-sm text-muted-foreground">Admin access required.</p>
      <Link to="/admin" className="mt-4 inline-block text-xs text-primary">Back to admin</Link>
    </div></AppShell>
  );

  const dupGroups = audit?.duplicate_fingerprint_groups ?? [];
  const badLang = audit?.invalid_language_rows ?? [];
  const healthy = audit && dupGroups.length === 0 && badLang.length === 0;

  return (
    <AppShell>
      <div className="mx-auto max-w-5xl px-4 py-4 space-y-4">
        <div className="flex items-center gap-2">
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
            <Fingerprint className="h-6 w-6" /> Identity Audit
          </h1>
          <Link to="/admin" className="ml-auto text-xs text-primary">Back to admin</Link>
          <button
            onClick={refresh}
            disabled={loading}
            className="inline-flex items-center gap-1 rounded-md bg-primary px-2.5 py-1 text-[11px] font-bold text-primary-foreground active:scale-[0.98] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
          </button>
        </div>

        <p className="text-xs text-muted-foreground">
          Lists any remaining duplicate fingerprints or non-canonical language codes in the master
          card-identity table. A clean result means live scans and manual entries resolve to one record.
        </p>

        {error && (
          <div className="rounded-lg bg-destructive/10 p-3 text-xs text-destructive ring-1 ring-destructive/30">
            {error}
          </div>
        )}

        {toast && (
          <div className="rounded-lg bg-emerald-500/10 p-3 text-xs font-semibold text-emerald-500 ring-1 ring-emerald-500/30">
            {toast}
          </div>
        )}

        {audit && (
          <div className="grid grid-cols-3 gap-2">
            <Stat label="Identities" value={audit.total_identities} />
            <Stat label="Duplicate groups" value={dupGroups.length} bad={dupGroups.length > 0} />
            <Stat label="Bad languages" value={badLang.length} bad={badLang.length > 0} />
          </div>
        )}

        {audit && (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder="Search by fingerprint…"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-9"
              />
            </div>
            <div className="flex items-center gap-1 rounded-lg bg-muted p-1 ring-1 ring-border/60">
              <FilterButton active={filter === "all"} onClick={() => setFilter("all")}>All</FilterButton>
              <FilterButton active={filter === "duplicates"} onClick={() => setFilter("duplicates")}>Duplicates</FilterButton>
              <FilterButton active={filter === "languages"} onClick={() => setFilter("languages")}>Languages</FilterButton>
            </div>
          </div>
        )}

        {healthy && (
          <div className="flex items-center gap-2 rounded-xl bg-emerald-500/10 p-4 text-sm font-semibold text-emerald-500 ring-1 ring-emerald-500/30">
            <CheckCircle2 className="h-5 w-5" /> All clear — no duplicate fingerprints or invalid language codes.
          </div>
        )}

        {visibleDupGroups.length > 0 && (
          <section className="space-y-2">
            <h2 className="flex items-center gap-2 text-sm font-bold text-destructive">
              <AlertTriangle className="h-4 w-4" /> Duplicate fingerprints ({visibleDupGroups.length}{q ? ` of ${dupGroups.length}` : ""})
            </h2>
            <div className="space-y-3">
              <PagedRecords rows={visibleDupGroups} as="div" label="groups">{(page) => page.map((g) => {
                const groupBusy = busyId === g.fingerprint;
                return (
                  <div key={g.fingerprint} className="pb-panel p-3 ring-1 ring-border/60">
                    <div className="mb-2 flex items-center gap-2 text-[11px] text-muted-foreground">
                      <code className="rounded bg-muted px-1.5 py-0.5 font-mono">{g.fingerprint}</code>
                      <span className="font-bold text-destructive">{g.copies} copies</span>
                    </div>
                    <div className="space-y-1.5">
                      {g.rows.map((r) => (
                        <RowLine
                          key={r.id} category={r.category} name={r.name} set={r.set} number={r.number} language={r.language} id={r.id}
                          action={
                            <button
                              onClick={() => handleMerge(g, r.id)}
                              disabled={!!busyId}
                              title="Keep this row and merge the others into it"
                              className="inline-flex items-center gap-1 rounded-md bg-primary px-2 py-0.5 text-[10px] font-bold text-primary-foreground active:scale-[0.98] disabled:opacity-40"
                            >
                              {groupBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : <GitMerge className="h-3 w-3" />}
                              Keep & merge
                            </button>
                          }
                        />
                      ))}
                    </div>
                  </div>
                );
              })}</PagedRecords>
            </div>
          </section>
        )}

        {visibleBadLang.length > 0 && (
          <section className="space-y-2">
            <h2 className="flex items-center gap-2 text-sm font-bold text-amber-500">
              <Languages className="h-4 w-4" /> Invalid language codes ({visibleBadLang.length}{q ? ` of ${badLang.length}` : ""})
            </h2>
            <div className="pb-panel p-3 ring-1 ring-border/60 space-y-1.5">
              <PagedRecords rows={visibleBadLang} as="div" label="cards">{(page) => page.map((r) => (
                <RowLine
                  key={r.id} category={r.category} name={r.name} set={r.set} number={r.number} language={r.language} id={r.id} highlightLang
                  action={
                    <button
                      onClick={() => handleRecanon(r.id)}
                      disabled={!!busyId}
                      title="Recompute canonical fingerprint + language"
                      className="inline-flex items-center gap-1 rounded-md bg-amber-500 px-2 py-0.5 text-[10px] font-bold text-background active:scale-[0.98] disabled:opacity-40"
                    >
                      {busyId === r.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Wand2 className="h-3 w-3" />}
                      Re-canonicalize
                    </button>
                  }
                />
              ))}</PagedRecords>
            </div>
          </section>
        )}

        {audit && visibleDupGroups.length === 0 && visibleBadLang.length === 0 && !healthy && (
          <div className="rounded-xl bg-muted/40 p-4 text-sm text-muted-foreground ring-1 ring-border/60 text-center">
            No results match your search{filter !== "all" ? ` in the "${filter}" filter` : ""}.
          </div>
        )}

        {audit && (
          <p className="text-[10px] text-muted-foreground">
            Generated {new Date(audit.generated_at).toLocaleString()}
          </p>
        )}

        <section className="space-y-3 border-t border-border/60 pt-4">
          <h2 className="flex items-center gap-2 text-sm font-bold">
            <ScrollText className="h-4 w-4" /> Action log
            <span className="font-normal text-muted-foreground">— merges &amp; re-canonicalizations</span>
          </h2>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <Input aria-label="Action log fingerprint" placeholder="Fingerprint…" value={logFp} onChange={(e) => setLogFp(e.target.value)} />
            <Input aria-label="Action log user" placeholder="User (username or id)…" value={logUser} onChange={(e) => setLogUser(e.target.value)} />
            <label className="flex flex-col gap-0.5">
              <span className="text-[10px] text-muted-foreground">From</span>
              <Input type="datetime-local" value={logFrom} onChange={(e) => setLogFrom(e.target.value)} />
            </label>
            <label className="flex flex-col gap-0.5">
              <span className="text-[10px] text-muted-foreground">To</span>
              <Input type="datetime-local" value={logTo} onChange={(e) => setLogTo(e.target.value)} />
            </label>
          </div>

          <div className="flex items-center gap-2">
            <Button
              size="sm"
              onClick={applyLogFilters}
              disabled={logLoading}
            >
              {logLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />} Apply filters
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={clearLogFilters}
            >
              <FilterX className="h-3.5 w-3.5" /> Clear
            </Button>
            {log && (
              <span className="ml-auto text-[10px] text-muted-foreground">
                {log.rows.length} shown · {log.total_matched} matched
              </span>
            )}
          </div>

          {logError && (
            <div className="rounded-lg bg-destructive/10 p-3 text-xs text-destructive ring-1 ring-destructive/30">{logError}</div>
          )}

          {log && log.rows.length === 0 && !logLoading && (
            <div className="rounded-xl bg-muted/40 p-4 text-center text-sm text-muted-foreground ring-1 ring-border/60">
              No actions match these filters.
            </div>
          )}

          {log && log.rows.length > 0 && (
            <div className="space-y-1.5">
              <PagedRecords rows={log.rows} as="div" label="entries">{(page) => page.map((r) => (
                <div key={r.id} className="rounded-lg bg-card p-2.5 ring-1 ring-border/60">
                   <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                    <span className="font-semibold">{r.detail}</span>
                    {r.identity_name && r.target_id ? (
                      <Link
                        to="/admin/identity/$id"
                        params={{ id: r.target_id }}
                        search={{ ...identityLogShortcut(search, "logFp", r.fingerprint || search.logFp || ""), fromFp: r.fingerprint || undefined }}
                        className="text-muted-foreground hover:text-primary hover:underline"
                      >
                        · {r.identity_name}
                      </Link>
                    ) : r.identity_name ? (
                      <span className="text-muted-foreground">· {r.identity_name}</span>
                    ) : null}
                    <span className="ml-auto text-[10px] text-muted-foreground">{new Date(r.created_at).toLocaleString()}</span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-muted-foreground">
                    {r.fingerprint && (
                      <Button asChild variant="ghost" size="sm" className="h-auto max-w-full whitespace-normal px-1.5 py-0.5 text-[10px]" title="Filter log by this fingerprint" aria-label={`Filter log by fingerprint ${r.fingerprint}`}>
                        <Link to="/admin/identity-audit" search={identityLogShortcut(search, "logFp", r.fingerprint)} resetScroll={false}>
                          <Filter className="shrink-0" /><code className="break-all font-mono">{r.fingerprint}</code>
                        </Link>
                      </Button>
                    )}
                    <span>
                      by{" "}
                      {r.admin_username ? (
                        <Link to="/seller/$username" params={{ username: r.admin_username }} search={{ ...identityLogShortcut(search, "logUser", r.admin_id), fromIdentityAudit: true }} className="hover:text-primary hover:underline">
                          {r.admin_username}
                        </Link>
                      ) : (
                        r.admin_id.slice(0, 8)
                      )}
                    </span>
                    <Button asChild variant="ghost" size="icon" className="h-7 w-7" title="Filter log by this user" aria-label={`Filter log by user ${r.admin_username || r.admin_id}`}>
                      <Link to="/admin/identity-audit" search={identityLogShortcut(search, "logUser", r.admin_id)} resetScroll={false}><Filter /></Link>
                    </Button>
                    {r.reason && <span className="italic">“{r.reason}”</span>}
                  </div>
                </div>
              ))}</PagedRecords>
            </div>
          )}
        </section>

      </div>
    </AppShell>
  );
}

function FilterButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={`rounded-md px-3 py-1 text-[11px] font-bold transition-colors ${
        active
          ? "bg-primary text-primary-foreground"
          : "text-muted-foreground hover:text-foreground"
      }`}
    >
      {children}
    </button>
  );
}

function Stat({ label, value, bad }: { label: string; value: number; bad?: boolean }) {
  return (
    <div className={`rounded-xl p-3 ring-1 ${bad ? "bg-destructive/10 ring-destructive/30" : "bg-card ring-border/60"}`}>
      <div className={`text-2xl font-bold ${bad ? "text-destructive" : ""}`}>{value}</div>
      <div className="text-[11px] text-muted-foreground">{label}</div>
    </div>
  );
}

function RowLine({
  category, name, set, number, language, id, highlightLang, action,
}: {
  category: string; name: string; set: string | null; number: string | null;
  language: string | null; id: string; highlightLang?: boolean; action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
      <span className="font-semibold">{name}</span>
      <span className="text-muted-foreground">{category}</span>
      {set && <span className="text-muted-foreground">· {set}</span>}
      {number && <span className="text-muted-foreground">#{number}</span>}
      <span className={`rounded px-1.5 py-0.5 text-[10px] ${highlightLang ? "bg-amber-500/15 text-amber-500 font-bold" : "bg-muted text-muted-foreground"}`}>
        lang: {language ?? "null"}
      </span>
      <code className="ml-auto font-mono text-[10px] text-muted-foreground">{id.slice(0, 8)}</code>
      {action}
    </div>
  );
}

