import { useEffect, useState, type ReactNode } from "react";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { brandHeaderLogo, BRAND_HEADER_LOGO_SIZE } from "@/lib/brand";

/**
 * Shown over the page while the server decides beta access. It stays fully opaque, so nothing of the
 * app is visible before the answer; it only replaces the blank dark screen with the brand and a clear status.
 */
function BetaChecking() {
  return (
    <div className="fixed inset-0 z-[400] flex flex-col items-center justify-center gap-5 bg-background px-6 text-center" role="status" aria-live="polite" data-testid="beta-checking">
      <img src={brandHeaderLogo} alt="PullBid Live" width={BRAND_HEADER_LOGO_SIZE.width} height={BRAND_HEADER_LOGO_SIZE.height} className="h-24 w-auto sm:h-28" />
      <div className="h-1 w-40 overflow-hidden rounded-full bg-muted" aria-hidden="true"><div className="h-full w-1/2 rounded-full bg-gold motion-safe:animate-pulse" /></div>
      <p className="text-sm font-semibold text-foreground">Opening PullBid Live…</p>
      <p className="max-w-xs text-xs text-muted-foreground">Checking your access. This takes a moment.</p>
    </div>
  );
}


// The server/database setting decides admission; browser flags cannot disable the check.
export const BETA_MODE_ENABLED = true;

/** The server's answer, or null when it could not be reached at all (offline, dropped connection). */
async function checkBetaAccess(): Promise<boolean | null> {
  try {
    // The sign-in token lets the server recognise staff; the server decides, this screen never reads a role.
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    const r = await fetch("/api/public/beta-status", { credentials: "include", cache: "no-store", headers: token ? { Authorization: `Bearer ${token}` } : {} });
    // Only the server's own yes or no counts as an answer; an offline page or an error is "could not reach".
    const j = r.ok ? await r.json().catch(() => null) : null;
    return typeof j?.ok === "boolean" ? j.ok : null;
  } catch {
    return null;
  }
}
// The account the server last let through in this tab. A lost connection must not throw that member out of
// the page they are working on (it wiped their screen); only the server saying no, or another account, does.
let grantedFor: string | null = null;

/**
 * Admission screen — appears only while the server-side admission setting is on (it is off: PullBid Live is open to every member).
 * Staff (owner, admin, moderator, support) are let through by the server after it verifies their sign-in.
 * Public marketing pages (no logged-in user) remain accessible.
 */
export function BetaGate({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const [hasCookie, setHasCookie] = useState<boolean>(false);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [checked, setChecked] = useState(false);
  useEffect(() => {
    if (!BETA_MODE_ENABLED || !user) return;
    let live = true;
    const known = grantedFor === user.id; // never carry one account's access over to the next
    setChecked(known);
    setHasCookie(known);
    void checkBetaAccess().then((ok) => {
      if (!live) return;
      if (ok === null && known) return;
      grantedFor = ok ? user.id : null;
      setHasCookie(ok === true); setChecked(true);
    });
    return () => { live = false; };
  }, [user?.id]);

  // One stable shape for every pass-through state, so the page underneath is never torn down and restarted
  // (that wiped half-typed messages). While the server check runs, an opaque cover hides it instead.
  const through = (cover: boolean) => <>{cover ? <BetaChecking /> : null}{children}</>;
  if (!BETA_MODE_ENABLED) return through(false);
  if (loading) return through(false);
  // Public marketing — only logged-in app is gated
  if (!user) return through(false);
  if (hasCookie) return through(false);
  // No cover while checking: the site is open to members, and the server still refuses data when admission is required.
  if (!checked) return through(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!password && !code) {
      setError("Enter the beta password or your invite code.");
      return;
    }
    setSubmitting(true);
    try {
      const r = await fetch("/api/public/beta-verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password, code }),
      });
      const json = await r.json().catch(() => ({}));
      if (!r.ok || !json.ok) {
        setError(json.error || "Invalid password or invite code");
        setSubmitting(false);
        return;
      }
      const ok = (await checkBetaAccess()) === true;
      grantedFor = ok && user ? user.id : null;
      setHasCookie(ok);
      setSubmitting(false);
    } catch {
      setError("Network error — try again.");
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[400] flex items-center justify-center bg-background px-4">
      <div className="w-full max-w-sm rounded-2xl border border-border bg-card p-6 shadow-xl">
        <div className="mb-2 text-[11px] font-bold uppercase tracking-wider text-amber-500">
          ● Private Beta
        </div>
        <h1 className="mb-1 text-xl font-bold">PullBid Live — Beta Access</h1>
        <p className="mb-5 text-sm text-muted-foreground">
          This environment is invite-only while we test. Enter your beta password or invite code to continue.
        </p>
        <form onSubmit={submit} className="space-y-3">
          <div>
            <label htmlFor="beta-password" className="mb-1 block text-xs font-medium text-muted-foreground">Beta password</label>
            <input
              id="beta-password"
              type="password"
              autoComplete="off"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
              placeholder="••••••••"
            />
          </div>
          <div className="text-center text-[11px] uppercase text-muted-foreground">or</div>
          <div>
            <label htmlFor="beta-invite-code" className="mb-1 block text-xs font-medium text-muted-foreground">Invite code</label>
            <input
              id="beta-invite-code"
              type="text"
              autoComplete="off"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm font-mono tracking-wider"
              placeholder="ABCD-1234"
            />
          </div>
          {error ? <div className="rounded bg-destructive/10 px-3 py-2 text-xs text-destructive">{error}</div> : null}
          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-xl bg-primary py-2.5 text-sm font-bold text-primary-foreground disabled:opacity-60"
          >
            {submitting ? "Checking…" : "Enter beta"}
          </button>
          <button
            type="button"
            onClick={async () => {
              const { supabase } = await import("@/integrations/supabase/client");
              await supabase.auth.signOut({ scope: "local" });
              window.location.href = "/";
            }}
            className="w-full text-center text-xs text-muted-foreground hover:text-foreground"
          >
            Sign out
          </button>
        </form>
      </div>
    </div>
  );
}
